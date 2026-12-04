import { useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useApp } from "../App";
import UnsavedChanges from "../components/UnsavedChanges";
import "../styles/ontology-manager.css";

type Item = { id: string; kind: string; text: string; quote: string; concept_id: string | null; decision: string };
type Draft = { id: string; revision: number; text: string; status: string; demo_only: boolean; items: Item[]; catalog: { version: string; nodes: { id: string; label: string }[] } };
type Listing = { items: { id: string; status: string; revision: number; demo_only: boolean }[]; current_id: string | null; can_manage: boolean; model_configured: boolean };
const empty = { kind: "UNKNOWN", text: "", quote: "", concept_id: "", decision: "PENDING" };
const decisions: Record<string,string> = { PENDING: "미처리", INCLUDE: "반영", EXCLUDE: "제외", HOLD: "보류" };
const kinds = { REQUIRED: '필수요건', PREFERRED: '우대요건', UNKNOWN: '유형 미분류' };

export default function OntologyManager() {
  const { jobs, user } = useApp();
  const [jid, setJid] = useState("");
  return <><h1>온톨로지</h1><label>공고 선택 <select value={jid} onChange={e=>{if(!jid||window.confirm('작성 중인 내용은 저장되지 않습니다. 공고를 전환할까요?'))setJid(e.target.value);}}>
    <option value="">공고를 선택해 주세요</option>{jobs.map(job=><option key={job.id} value={job.id}>{job.title}</option>)}
  </select></label>{jid && <Workspace key={`${user?.id}:${jid}`} jid={jid} />}</>;
}

function Workspace({ jid }: { jid: string }) {
  const allowNavigation = useRef(false);
  const [list, setList] = useState<Listing | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [text, setText] = useState("");
  const [sourceId, setSourceId] = useState<string | null>(null);
  const [requestId, setRequestId] = useState(crypto.randomUUID());
  const [edit, setEdit] = useState<{ id?: string; kind: string; text: string; quote: string; concept_id: string; decision: string }>({...empty});
  const [reason, setReason] = useState("");
  const [batch, setBatch] = useState("");
  const [batchKind, setBatchKind] = useState('REQUIRED');
  const [inputMessage, setInputMessage] = useState('');
  const [reviewMessage, setReviewMessage] = useState('');
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<{ at: number; reason: string; after: { revision: number } }[]>([]);
  const base = `/jobs/${jid}/ontology`;
  const savedItem = draft?.items.find(item=>item.id===edit.id);
  const editDirty = !!reason || (!!savedItem && (['kind','text','quote','decision','concept_id'] as const).some(key=>(savedItem[key]||'')!==edit[key]));
  async function refresh() { setList(await api<Listing>(base)); }
  useEffect(()=>{ let active=true; api<Listing>(base).then(x=>{if(active)setList(x);}).catch(e=>{if(active)setMessage(e.message);});return()=>{active=false;}; },[base]);
  async function action(fn: ()=>Promise<void>, notify = setMessage) {
    setBusy(true);notify("");try {await fn();} catch(e) {notify(e instanceof Error?e.message:"처리 실패");} finally {setBusy(false);}
  }
  async function load(id: string) {
    if ((editDirty || batch) && !window.confirm("작성 중인 항목을 닫고 다른 초안을 열까요?")) return;
    await action(async()=>{setDraft(await api<Draft>(`${base}/${id}`));setEdit({...empty});setReason("");setBatch('');setHistory([]);});
  }
  const readonly=draft?.status==='APPROVED';
  return <div className="ontology-manager">
    <p className="notice">① 공고 원문 등록 → ② 필수·우대 요건 추가 → ③ 연결 개념 검토 → ④ 공고 관리자 승인·OWL 다운로드</p>
    <UnsavedChanges when={!!text || (!readonly && (editDirty || !!batch)) || busy} busy={busy} allowNavigation={allowNavigation} />
    {message && <p role="status" className="notice">{message}</p>}
    {list?.can_manage && <details><summary>새 원문 등록</summary>
      <label>공고 PDF<input type="file" accept=".pdf,application/pdf" disabled={busy} onChange={e=>{
        const file=e.target.files?.[0];if(!file)return;
        if(file.size>20*1024*1024){setMessage("PDF는 20MB 이하로 등록해 주세요.");return;}
        void action(async()=>{const form=new FormData();form.append('file',file);
          const data=await api<{text:string;source_id:string}>(`${base}/pdf`,{method:'POST',body:form});setText(data.text);setSourceId(data.source_id);setRequestId(crypto.randomUUID());});
      }} /></label>
      <label>공고 원문 · 추출 내용 확인<textarea rows={10} maxLength={40000} value={text} onChange={e=>{setText(e.target.value);setRequestId(crypto.randomUUID());}} /></label>
      <button className="primary" disabled={busy||!text.trim()} onClick={()=>void action(async()=>{
        setDraft(await api<Draft>(base,{method:'POST',body:JSON.stringify({text,source_id:sourceId,request_id:requestId})}));
        setText("");setSourceId(null);setEdit({...empty});setHistory([]);await refresh();
      })}>원문 확인 · 초안 생성</button>
    </details>}
    <div className="toolbar"><h2>버전 목록</h2><span className="spacer" /><button disabled={busy} onClick={()=>void action(refresh)}>새로고침</button></div>
    <div className="toolbar">{list?.items.map((x,i)=><button disabled={busy} key={x.id} onClick={()=>void load(x.id)}>
      버전 {list.items.length-i} · {x.status==='APPROVED'?'승인':'초안'}{x.id===list.current_id?' · 적용 중':''}{x.demo_only?' · 예시 기준':''}
    </button>)}</div>
    {list && !list.items.length && <p>등록된 온톨로지가 없습니다. 공고 원문을 등록해 주세요.</p>}
    {draft && <>
      <div className="toolbar"><h2>공고 요건</h2><span>총 {draft.items.length}개</span><span className="spacer" />
        {!readonly && list?.can_manage && <button disabled={busy||!!draft.items.length||!list.model_configured} onClick={()=>void action(async()=>{
          setDraft(await api<Draft>(`${base}/${draft.id}/extract`,{method:'POST',timeoutMs:110000,body:JSON.stringify({revision:draft.revision,reason:'로컬 모델 요건 추출'})}));await refresh();
        })}>{busy?'처리 중…':'로컬 모델로 요건 추출'}</button>}
      </div>
      {draft.demo_only && <p className="notice">예시 직무 기준으로 만든 버전입니다. 개발·시연 모드에서는 검토 후 승인·다운로드할 수 있습니다. 운영 환경에서는 확정 기준으로 새 초안을 만들어 주세요.</p>}
      <p>기준 버전 · {draft.catalog.version || '미연결'}</p>
      {!readonly && <p>{list?.model_configured ? 'AI 추출은 원문에서 여러 요건과 필수·우대 유형을 제안합니다. 추출 후 연결 개념과 내용을 검토해 주세요.' : 'AI 자동 추출은 연결 전입니다. 아래에서 요건을 직접 추가해도 OWL을 만들 수 있습니다.'}{!!draft.items.length && ' 기존 항목이 있는 버전은 자동 추출로 덮어쓰지 않습니다.'}</p>}
      <div className="ontology-columns"><section><h3>원문</h3><pre className="ontology-source">{draft.text}</pre></section>
      <section><h3>요건 항목</h3>
        {!readonly && <section className="ontology-batch"><h3>요건 추가</h3>
          <p>한 개든 여러 개든 여기에 입력하세요. 같은 유형의 원문 문장을 한 줄에 하나씩 넣으면 됩니다.</p>
          <label>추가할 유형<select disabled={busy} value={batchKind} onChange={e=>setBatchKind(e.target.value)}><option value="REQUIRED">필수요건</option><option value="PREFERRED">우대요건</option></select></label>
          <label>공고 원문에서 복사한 요건<textarea disabled={busy} rows={4} value={batch} maxLength={40000} onChange={e=>setBatch(e.target.value)} placeholder={'문서 관리 경험이 있어야 합니다.\n사무용 프로그램을 사용할 수 있어야 합니다.'}/></label>
          <button disabled={busy||!batch.trim()} onClick={()=>void action(async()=>{
            const lines=[...new Set(batch.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))];
            if(lines.some(x=>x.length>2000||!draft.text.includes(x))) throw new Error('각 줄은 2,000자 이내의 공고 원문 문장이어야 합니다. 원문에서 그대로 복사해 주세요.');
            if(draft.items.length+lines.length>100) throw new Error('요건은 최대 100개까지 등록할 수 있습니다.');
            let current=draft;
            for(let i=0;i<lines.length;i++){
              current=await api<Draft>(`${base}/${draft.id}/items`,{method:'POST',body:JSON.stringify({kind:batchKind,text:lines[i],quote:lines[i],concept_id:null,decision:'PENDING',revision:current.revision,reason:'공고 원문에서 직접 추가'})});
              setDraft(current);setBatch(lines.slice(i+1).join('\n'));
            }
            setInputMessage(`${lines.length}개 요건을 추가했습니다. 아래 목록에서 요건을 선택해 검토해 주세요.`);await refresh();
          },setInputMessage)}>{busy?'처리 중…':'요건 추가'}</button>
          <p role="status" className="ontology-inline-status">{inputMessage}</p>
        </section>}
        {Object.entries(kinds).map(([kind,label])=><section key={kind} className="ontology-group"><h4>{label} · {draft.items.filter(x=>x.kind===kind).length}개</h4>
          {kind==='UNKNOWN' && draft.items.some(x=>x.kind===kind) && <p>AI가 필수·우대를 구분하지 못한 항목입니다. 원문을 보고 유형을 정하거나 제외해 주세요.</p>}
          {draft.items.filter(x=>x.kind===kind).map(item=><button className="ontology-item" key={item.id} disabled={busy} aria-pressed={edit.id===item.id} onClick={()=>{if(editDirty&&!window.confirm('저장하지 않은 편집을 닫고 이 요건을 열까요?'))return;setEdit({id:item.id,kind:item.kind,text:item.text,quote:item.quote,decision:item.decision,concept_id:item.concept_id||''});setReason('');setReviewMessage('');}}>{decisions[item.decision]} · {item.text}</button>)}
        </section>)}
        {!readonly && edit.id && <>
          <h3>선택한 요건 검토</h3>
          <label>요건 유형<select value={edit.kind} onChange={e=>setEdit({...edit,kind:e.target.value})}><option value="UNKNOWN" disabled>필수 또는 우대를 선택하세요</option><option value="REQUIRED">필수요건</option><option value="PREFERRED">우대요건</option></select></label>
          <label>요건 내용<textarea value={edit.text} maxLength={2000} onChange={e=>setEdit({...edit,text:e.target.value})} /></label>
          <label>근거 구절 · 원문 그대로<textarea value={edit.quote} maxLength={2000} onChange={e=>setEdit({...edit,quote:e.target.value})} /></label>
          <label>기존 개념<select value={edit.concept_id} onChange={e=>setEdit({...edit,concept_id:e.target.value})}><option value="">미연결</option>{draft.catalog.nodes.map(n=><option key={n.id} value={n.id}>{n.label} · {n.id}</option>)}</select></label>
          <label>검토 결과<select value={edit.decision} onChange={e=>setEdit({...edit,decision:e.target.value})}>
            {!['INCLUDE','EXCLUDE'].includes(edit.decision) && <option value={edit.decision} disabled>반영 또는 제외를 선택하세요</option>}
            <option value="INCLUDE">반영</option><option value="EXCLUDE">제외</option>
          </select></label>
          {edit.decision==='HOLD' && <p>이전에 보류로 저장한 요건입니다. 반영 또는 제외를 선택해 검토를 마쳐 주세요.</p>}
          <label>판정·수정 사유<textarea value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)} /></label>
          <button disabled={busy||!['INCLUDE','EXCLUDE'].includes(edit.decision)||!reason.trim()||!edit.text.trim()||!edit.quote.trim()} onClick={()=>void action(async()=>{
            setDraft(await api<Draft>(`${base}/${draft.id}/items`,{method:'POST',body:JSON.stringify({...edit,concept_id:edit.concept_id||null,revision:draft.revision,reason})}));
            setReason("");setReviewMessage('검토를 저장했습니다.');await refresh();
          },setReviewMessage)}>검토 저장</button>
          <p role="status" className="ontology-inline-status">{reviewMessage}</p>
        </>}
        {readonly && edit.id && <><p>{edit.text}</p><blockquote>{edit.quote}</blockquote><p>연결 개념 · {edit.concept_id}</p></>}
      </section></div>
      <div className="toolbar">
        {!readonly && list?.can_manage && <button className="primary" disabled={busy} onClick={()=>{
          if(!draft.items.length){setMessage('요건이 아직 없습니다. 원문에서 요건과 근거 구절을 등록하고 검토 저장을 눌러 주세요.');return;}
          if(draft.items.some(x=>!['INCLUDE','EXCLUDE'].includes(x.decision))){setMessage('모든 요건의 검토 결과를 반영 또는 제외로 저장한 뒤 승인해 주세요.');return;}
          if(!draft.items.some(x=>x.decision==='INCLUDE')){setMessage('반영할 요건이 한 개 이상 필요합니다.');return;}
          if(!window.confirm('모든 반영 요건과 근거를 확인했나요? OWL을 검증하고 이 버전을 승인합니다.'))return;
          void action(async()=>{setDraft(await api<Draft>(`${base}/${draft.id}/approve`,{method:'POST',body:JSON.stringify({revision:draft.revision,reason:'공고 관리자 최종 승인'})}));await refresh();});
        }}>공고 관리자로 승인 · OWL 생성</button>}
        {readonly && <button disabled={busy} onClick={()=>void action(async()=>{
          const blob=await api<Blob>(`${base}/${draft.id}/download`,{responseType:'blob',headers:{Accept:'application/rdf+xml'}});
          if(!blob.size || !blob.type.includes('application/rdf+xml')) throw new Error('OWL 파일 응답을 확인할 수 없습니다. 다시 로그인하거나 서버 상태를 확인해 주세요.');
          const url=URL.createObjectURL(blob);const link=document.createElement('a');
          link.href=url;link.download=`opal-requirements-${draft.id}.owl`;document.body.appendChild(link);link.click();link.remove();
          window.setTimeout(()=>URL.revokeObjectURL(url),60000);
          setMessage('OWL 파일을 준비했습니다. 브라우저 다운로드 목록을 확인해 주세요.');
        })}>{busy?'파일 준비 중…':'승인 OWL 다운로드'}</button>}
        {readonly && list?.can_manage && draft.id!==list.current_id && <button disabled={busy} onClick={()=>{
          const reason=window.prompt('적용 버전 변경 사유');if(!reason?.trim())return;
          void action(async()=>{await api(`${base}/${draft.id}/activate`,{method:'POST',body:JSON.stringify({revision:draft.revision,reason})});await refresh();});
        }}>이 버전 적용</button>}
        <button disabled={busy} onClick={()=>void action(async()=>{setHistory(await api(`${base}/${draft.id}/history`));})}>검토 이력</button>
      </div>
      {message && <p role="status" className="notice">{message}</p>}
      {!!history.length && <ul>{history.map((h,i)=><li key={i}>수정 버전 {h.after.revision} · {new Date(h.at*1000).toLocaleString('ko-KR')} · {h.reason}</li>)}</ul>}
    </>}
  </div>;
}
