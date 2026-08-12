# Application Design 계획

**작성일**: 2026-08-12
**단계**: INCEPTION - Application Design (Part 1: 계획 + 질문)
**상태**: 답변 대기

이 문서는 두 가지를 담습니다: (1) Application Design에서 만들 산출물과 작업 단계 체크리스트, (2) 컴포넌트 구조를 좌우하는 열린 결정에 대한 질문. **질문에 답해 주셔야 산출물 생성으로 넘어갑니다.**

Application Design은 **고수준 컴포넌트 식별과 service 계층 설계**에 집중합니다. 상세 business logic(예: 주문 알고리즘의 세부, DDL 컬럼 정의)은 이후 CONSTRUCTION 단계의 Functional Design에서 unit별로 다룹니다.

---

## A. 생성할 산출물 (Mandatory Artifacts)

- [ ] `components.md` — 컴포넌트 정의와 고수준 책임
- [ ] `component-methods.md` — 각 컴포넌트의 method signature와 목적 (상세 business rule은 Functional Design에서)
- [ ] `services.md` — service 정의와 orchestration 패턴
- [ ] `component-dependency.md` — 의존 관계 매트릭스와 통신 패턴, data flow
- [ ] `application-design.md` — 위 문서들을 통합한 문서
- [ ] 설계 완전성·일관성 검증

## B. 작업 단계

- [ ] requirements.md와 execution-plan.md의 컴포넌트 관련 요구 정리
- [ ] backend 컴포넌트 경계 식별 (routes / services / repositories / middleware / config)
- [ ] frontend 컴포넌트 경계 식별 (apiClient / pages / context)
- [ ] 신규 인프라 구성요소의 논리적 컴포넌트 매핑 (상세는 Infrastructure Design)
- [ ] 컴포넌트 method signature 정의
- [ ] service 계층 orchestration 패턴 정의
- [ ] 의존 관계와 통신 패턴 매핑
- [ ] Mermaid 다이어그램 검증

---

## C. 결정이 필요한 질문

**답변 방법**: 각 질문의 `[Answer]:` 뒤에 알파벳을 적어주세요. 보기에 없으면 `X`를 고르고 뒤에 자유롭게 적어주세요. 다 되면 "완료"라고 알려주세요.

각 질문에는 제 권장안과 근거를 붙였습니다. 권장을 그대로 택하셔도 됩니다.

### Question 1 — Domain 계층 추출 범위
requirements FR-12는 "주문 생성 로직을 domain function으로 추출"을 요구합니다(TD-2 주문 경로). 이때 나머지 resource(products, auth, analytics)도 같은 계층 구조로 맞출지 결정이 필요합니다.

A) 주문 경로만 추출 — orders만 service/domain으로 빼고, 나머지는 현행 route handler 유지 (최소 변경, 범위 집중)

B) 전 resource를 일관된 계층으로 — 모든 resource를 `routes → services → repositories` 3계층으로 통일 (일관성 최상, 작업량 큼, test 붙이기 가장 쉬움)

C) 절충 — orders는 full 3계층, 나머지는 DB 접근만 repository로 분리하고 service는 생략 (테스트 가능성 확보 + 과도한 추상화 회피) *(권장)*

X) Other (please describe after [Answer]: tag below)

[Answer]: A

### Question 2 — DB 접근 추상화 방식
NFR-TEST-2는 "test database 또는 주입된 connection을 허용하도록 DB 접근 계층 리팩터링"을 요구합니다. `pg` Pool을 어떻게 감쌀지입니다.

A) Repository 패턴 — resource별 repository 클래스/모듈이 SQL을 소유, service가 repository를 호출 (테스트 시 repository mock 용이) *(권장)*

B) 얇은 query 헬퍼 — `query(sql, params)` 함수 하나만 두고 handler가 직접 SQL 작성 (최소 추상화, 현행에 가장 가까움)

C) Query builder / ORM 도입 (예: Knex, Drizzle) — SQL 작성 부담 감소, 러닝커브와 의존성 추가

X) Other (please describe after [Answer]: tag below)

[Answer]: A

### Question 3 — 입력 검증 방식
FR-16은 전 endpoint 입력 검증을 요구합니다. 라이브러리 선택입니다.

A) Zod — schema 기반, TypeScript 타입 추론 연동, 런타임 검증. 응답/요청 타입의 단일 출처로 활용 가능 *(권장)*

B) express-validator — Express 미들웨어 친화적, 체이닝 방식

C) 수동 검증 — 의존성 없이 직접 작성, 반복 코드 증가

X) Other (please describe after [Answer]: tag below)

[Answer]: A

### Question 4 — 설정과 secret 로딩 패턴
FR-30~32, NFR-SEC-3은 환경변수 외부화 + startup 검증 + Secrets Manager 사용을 요구합니다. 로딩 방식입니다.

A) 중앙 config 모듈 — startup 시 환경변수(로컬은 dotenv, 배포는 Secrets Manager가 주입한 env)를 한 번 읽어 검증하고, 앱 전체는 typed config 객체를 참조 *(권장)*

B) 각 모듈이 `process.env` 직접 참조 — 현행 방식 유지, 검증만 startup에 추가

C) config 모듈 + 런타임 Secrets Manager 직접 조회 — 앱이 부팅 시 SDK로 secret을 직접 fetch

X) Other (please describe after [Answer]: tag below)

[Answer]: A

**참고**: A를 택하면 "Secrets Manager 값을 어떻게 env로 주입하는지"(예: launch template user data가 secret을 읽어 환경변수로 export, 또는 앱이 부팅 시 1회 조회)는 Infrastructure Design에서 확정합니다.

### Question 5 — 비밀번호 해싱 라이브러리
가정 A-1 관련. 현재 `bcrypt`(native module)는 배포 시 인스턴스에서 컴파일이 필요합니다.

A) `bcryptjs`로 교체 — 순수 JS, native 컴파일 불필요, 배포·CI 단순화. 해시 성능은 다소 낮으나 로그인 빈도상 무방 *(권장)*

B) `bcrypt` 유지 — CI 사전 빌드 artifact로 native 문제 회피(D-8). 성능 우위 유지, 빌드 복잡도 증가

X) Other (please describe after [Answer]: tag below)

[Answer]: A

### Question 6 — Migration 도구
FR-11은 versioned migration 메커니즘을 요구합니다.

A) `node-pg-migrate` — PostgreSQL 전용, JS/SQL migration, up/down 지원 *(권장)*

B) 순수 SQL 파일 + 간단한 runner 스크립트 — 의존성 최소, 도구 학습 없음. 버전 관리 직접 구현

C) Umzug 등 범용 migration 프레임워크

X) Other (please describe after [Answer]: tag below)

[Answer]: A

### Question 7 — Frontend apiClient와 공유 타입
FR-26은 apiClient 통합을 요구합니다. TD-7(공유 타입 부재)을 이 기회에 함께 다룰지입니다(현재 Out of Scope이나 저비용이면 재검토 가능).

A) apiClient만 도입, 타입은 frontend 로컬 유지 — 범위 최소, TD-7은 별도 과제로 *(권장, 현행 범위 준수)*

B) apiClient + 공유 타입 package 신설 — `packages/shared`에 도메인 타입을 두고 api·frontend가 공유. TD-7 해소, 범위 확대

C) apiClient + frontend 내 타입 재정리(중복 제거)만 — 새 package 없이 frontend 안에서만 단일화

X) Other (please describe after [Answer]: tag below)

[Answer]: A

### Question 8 — 오류 응답 형식(error envelope)
FR-19는 global error handler와 일관된 JSON 오류 형식을 요구합니다. 기존 코드는 `{ "error": "..." }` 형식을 씁니다.

A) 기존 형식 유지 — `{ "error": "message" }`. 기존 클라이언트·화면과 호환, 계약 변경 없음 *(권장)*

B) 확장 형식 — `{ "error": { "code": "...", "message": "...", "details": [...] } }`. 검증 실패 상세 전달에 유리하나 프론트엔드 처리 변경 필요

X) Other (please describe after [Answer]: tag below)

[Answer]: A

---

## D. 참고: 이미 확정되어 다시 묻지 않는 사항

- 대상 아키텍처(RDS/ALB/ASG/S3/CloudFront/CloudFormation), 리전, 스택은 requirements.md와 execution-plan.md에서 확정
- 금액 `NUMERIC(12,2)` + frontend 문자열 처리(D-4), soft delete(D-5), WAF rate limit(D-6), 2개 인증서(D-7), CI artifact(D-8)
- unit 경계(U0~U6)는 execution-plan.md 초안 기준, Units Generation에서 확정
- AI-DLC extension 3종 미적용(D-9)
