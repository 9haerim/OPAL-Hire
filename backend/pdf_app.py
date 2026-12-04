"""PDF 구조를 기준으로 업로드 검사. 기존 인증·재설정 앱 유지."""

import io

from fastapi import HTTPException
from pypdf import PdfReader
from pypdf.generic import (
    ArrayObject,
    DictionaryObject,
    IndirectObject,
    NameObject,
    TextStringObject,
    ByteStringObject,
)

from .recovery_app import app
from . import app as core


def inspect_pdf(content, filename):
    if (
        not filename.lower().endswith(".pdf")
        or not content.startswith(b"%PDF-")
    ):
        core.fail(400, "PDF 형식만 지원합니다.")

    try:
        reader = PdfReader(io.BytesIO(content), strict=True)

        if reader.is_encrypted:
            core.fail(
                400,
                "암호화된 PDF입니다. 암호를 해제한 파일을 올려 주세요.",
            )

        pages = len(reader.pages)

        if not 1 <= pages <= 30:
            core.fail(400, "PDF는 1~30페이지까지 지원합니다.")

        root = reader.trailer["/Root"]

        # 시작 페이지·확대 위치 지정은 허용.
        # 스크립트 등 자동 실행 동작은 차단.
        opening = root.get("/OpenAction")

        if opening is not None:
            opening = opening.get_object()

            destination = isinstance(
                opening,
                (
                    ArrayObject,
                    NameObject,
                    TextStringObject,
                    ByteStringObject,
                ),
            )

            internal_jump = (
                isinstance(opening, DictionaryObject)
                and opening.get("/S") == "/GoTo"
                and "/D" in opening
                and set(opening.keys()) <= {"/S", "/D", "/Type"}
            )

            if not (destination or internal_jump):
                core.fail(400, "자동 실행 동작이 있는 PDF입니다.")

        # 원시 문자열 검색 대신 실제 PDF 객체 구조 검사.
        blocked_keys = {
            "/JS",
            "/JavaScript",
            "/EmbeddedFiles",
            "/EF",
            "/AA",
            "/XFA",
            "/RichMediaContent",
            "/RichMediaSettings",
        }

        blocked_actions = {
            "/JavaScript",
            "/Launch",
            "/GoToR",
            "/GoToE",
            "/SubmitForm",
            "/ImportData",
            "/Rendition",
            "/Movie",
            "/Sound",
        }

        stack = [(root, 0)]
        seen_refs = set()
        seen_objects = set()
        count = 0

        while stack:
            value, depth = stack.pop()
            count += 1

            if count > 50000 or depth > 200:
                core.fail(
                    400,
                    "PDF 구조가 복잡해 검사할 수 없습니다.",
                )

            if isinstance(value, IndirectObject):
                reference = (value.idnum, value.generation)

                if reference in seen_refs:
                    continue

                seen_refs.add(reference)
                value = value.get_object()

            if not isinstance(
                value,
                (DictionaryObject, ArrayObject),
            ):
                continue

            identity = id(value)

            if identity in seen_objects:
                continue

            seen_objects.add(identity)

            if isinstance(value, DictionaryObject):
                if blocked_keys.intersection(value.keys()):
                    core.fail(
                        400,
                        "스크립트·첨부·추가 동작이 있는 PDF는 "
                        "지원하지 않습니다.",
                    )

                if value.get("/Type") == "/EmbeddedFile":
                    core.fail(
                        400,
                        "첨부 파일이 포함된 PDF는 지원하지 않습니다.",
                    )

                if value.get("/S") in blocked_actions:
                    core.fail(
                        400,
                        "외부 실행 또는 전송 동작이 있는 PDF는 "
                        "지원하지 않습니다.",
                    )

                if value.get("/Subtype") in {
                    "/FileAttachment",
                    "/RichMedia",
                    "/Movie",
                    "/Sound",
                }:
                    core.fail(
                        400,
                        "첨부 또는 멀티미디어가 포함된 PDF는 "
                        "지원하지 않습니다.",
                    )

                children = value.values()
            else:
                children = value

            stack.extend(
                (child, depth + 1)
                for child in children
            )

        text = "".join(
            page.extract_text() or ""
            for page in reader.pages
        )

        if len(text.strip()) < 10:
            core.fail(
                400,
                "OCR이 필요한 문서입니다. 텍스트 PDF를 올려 주세요.",
            )

        return pages

    except HTTPException:
        raise

    except Exception:
        core.fail(
            400,
            "PDF 구조를 읽을 수 없습니다. 파일을 확인해 주세요.",
        )


# 기존 업로드 API에서 사용하는 검사 함수만 교체.
core.inspect_pdf = inspect_pdf