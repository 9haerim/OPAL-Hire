import "./hero.css";
export default function Hero() {
  return (<div className="opalHero">
<header>
<a className="brand" href="/">
<svg viewBox="-70 -70 140 140" aria-hidden="true">
<g stroke="#c5ebe1" strokeWidth="1">
<path fill="#ade6d3" d="M0 -66L-65 -10L-7 -8Z"/>
<path fill="#79c5b7" d="M0 -66L55 -32L-7 -8Z"/>
<path fill="#399d9e" d="M55 -32L65 18L-7 -8Z"/>
<path fill="#23868a" d="M65 18L13 65L-7 -8Z"/>
<path fill="#57b5a5" d="M13 65L-46 37L-7 -8Z"/>
<path fill="#80cdbc" d="M-46 37L-65 -10L-7 -8Z"/>
</g>
</svg>OPAL Hire</a>
<nav>
<a href="/about">서비스 소개</a>
<a href="/ontology">온톨로지</a>
<a href="/signup">회원가입</a>
<a className="outline" href="/login">로그인</a>
</nav>
</header>
<main>
<section className="copy">
<small><strong>O</strong>ntology-based <strong>P</strong>rivacy <strong>A</strong>nd <strong>L</strong>inking</small>
<h1>개인정보는 가리고, <em>직무 경험은 선명하게</em></h1>
<p>OPAL Hire는 지원자가 해온 일을 공고의 요건과 연결해,<br />
채용 담당자가 그 근거를 확인할 수 있도록 돕습니다.</p>
<div className="actions">
<a className="mint" href="/jobs">서비스 시작하기 →</a>
<a className="outline" href="/about">서비스 소개</a>
</div>
</section>
<svg className="map" viewBox="0 0 760 316" role="img" aria-label="지원서의 직무 경험을 추출하고 개인정보를 보호한 뒤 온톨로지로 공고 요건과 연결하여 담당자가 검토합니다">
<g fill="none" stroke="#40645c">
<path d="M0 53H80 Q113 53 136 81L186 134 Q207 160 232 160H528 Q554 160 577 133L627 79 Q649 53 680 53H760 M0 265H80 Q112 265 136 238L187 184 Q210 160 232 160 M528 160 Q553 160 576 185L628 240 Q651 265 680 265H760 M0 160H166 M594 160H760 M380 36V66 M380 255V284"/>
<circle cx="380" cy="160" r="96" strokeDasharray="2 6"/>
<circle cx="380" cy="160" r="126" strokeDasharray="2 8"/>
</g>
<circle cx="80" cy="53" r="13" fill="#0c1917" stroke="#8acdbf"/>
<circle cx="80" cy="53" r="3" fill="#a4e7d7"/>
<text x="80" y="32" textAnchor="middle" fill="#a2c4bc" fontSize="13">지원서</text>
<circle cx="115" cy="160" r="13" fill="#0c1917" stroke="#8acdbf"/>
<circle cx="115" cy="160" r="3" fill="#a4e7d7"/>
<text x="115" y="139" textAnchor="middle" fill="#a2c4bc" fontSize="13">직무 경험</text>
<circle cx="80" cy="265" r="13" fill="#0c1917" stroke="#8acdbf"/>
<circle cx="80" cy="265" r="3" fill="#a4e7d7"/>
<text x="80" y="294" textAnchor="middle" fill="#a2c4bc" fontSize="13">개인정보 보호</text>
<circle cx="680" cy="53" r="13" fill="#0c1917" stroke="#8acdbf"/>
<circle cx="680" cy="53" r="3" fill="#a4e7d7"/>
<text x="680" y="32" textAnchor="middle" fill="#a2c4bc" fontSize="13">공고 요건</text>
<circle cx="645" cy="160" r="13" fill="#0c1917" stroke="#8acdbf"/>
<circle cx="645" cy="160" r="3" fill="#a4e7d7"/>
<text x="645" y="139" textAnchor="middle" fill="#a2c4bc" fontSize="13">직무 역량</text>
<circle cx="680" cy="265" r="13" fill="#0c1917" stroke="#8acdbf"/>
<circle cx="680" cy="265" r="3" fill="#a4e7d7"/>
<text x="680" y="294" textAnchor="middle" fill="#a2c4bc" fontSize="13">담당자 검토</text>
<circle cx="380" cy="35" r="13" fill="#0c1917" stroke="#8acdbf"/>
<circle cx="380" cy="35" r="3" fill="#a4e7d7"/>
<text x="380" y="14" textAnchor="middle" fill="#a2c4bc" fontSize="13">Ontology</text>
<circle cx="380" cy="285" r="13" fill="#0c1917" stroke="#8acdbf"/>
<circle cx="380" cy="285" r="3" fill="#a4e7d7"/>
<text x="380" y="314" textAnchor="middle" fill="#a2c4bc" fontSize="13">Evidence Linking</text>
<text x="190" y="164" textAnchor="middle" fill="#a2c4bc" fontSize="13">Extract</text>
<text x="572" y="164" textAnchor="middle" fill="#a2c4bc" fontSize="13">Link</text>
<g transform="translate(380 160)">
<g stroke="#c5ebe1" strokeWidth="1">
<path fill="#ade6d3" d="M0 -66L-65 -10L-7 -8Z"/>
<path fill="#79c5b7" d="M0 -66L55 -32L-7 -8Z"/>
<path fill="#399d9e" d="M55 -32L65 18L-7 -8Z"/>
<path fill="#23868a" d="M65 18L13 65L-7 -8Z"/>
<path fill="#57b5a5" d="M13 65L-46 37L-7 -8Z"/>
<path fill="#80cdbc" d="M-46 37L-65 -10L-7 -8Z"/>
</g>
</g>
</svg>
<section className="features" aria-label="핵심 기능">
<div>
<svg viewBox="0 0 24 24" aria-hidden="true">
<path d="M12 3l8 3v6c0 5-4 8-8 10-4-2-8-5-8-10V6z M8 12l3 3 5-6"/>
</svg>
<strong>Privacy</strong>
<span>개인정보 보호</span>
</div>
<div>
<svg viewBox="0 0 24 24" aria-hidden="true">
<path d="M12 8v4M5 17v-3l7-3 7 3v3 M14.5 5a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0 M8 19a3 3 0 1 0-6 0 3 3 0 0 0 6 0 M22 19a3 3 0 1 0-6 0 3 3 0 0 0 6 0"/>
</svg>
<strong>Ontology</strong>
<span>직무 근거 연결</span>
</div>
<div>
<svg viewBox="0 0 24 24" aria-hidden="true">
<path d="M15 7a4 4 0 1 0-8 0 4 4 0 0 0 8 0 M2 21c0-8 7-11 13-8 M15 17l3 3 5-6"/>
</svg>
<strong>Human Review</strong>
<span>사람 중심 평가</span>
</div>
</section>
</main>
</div>);
}
