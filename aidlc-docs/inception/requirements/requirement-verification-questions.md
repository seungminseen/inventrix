# Requirements 확인 질문

PO 프롬프트로 목표와 대상 아키텍처가 확정되었습니다. 이전 버전의 질문 중 목표·범위·용도에 관한 항목(Q1~Q6)은 PO 입력으로 해소되어 제거했습니다.

남은 것은 **제가 임의로 정하면 안 되는 트레이드오프 8건**입니다. 근거와 상세 분석은 `improvement-direction-proposal.md`에 있고, 각 질문에 해당 절 번호를 표기했습니다.

**답변 방법**: 각 질문의 `[Answer]:` 뒤에 알파벳을 적어주세요. 보기에 맞는 것이 없으면 `X`를 고르고 뒤에 내용을 자유롭게 적어주세요.

전부 작성하신 뒤 "완료" 라고 알려주세요.

---

## 섹션 1. 실행 범위와 검증

## Question 1
**test 안전망(Phase 0)을 포함할까요?** (제안서 7절, 4.5절)

PostgreSQL 전환은 약 25개 쿼리 지점을 전부 동기→비동기로 바꾸는 작업이고, 현재 test coverage는 0%입니다. 검증 수단 없이 진행하면 회귀를 발견할 방법이 배포 후 수동 확인뿐입니다.

A) 포함 — 14개 endpoint characterization test를 먼저 작성한 뒤 마이그레이션 진행 (권장)

B) 축소 포함 — 주문·재고 등 핵심 흐름(BT-05, BT-12, BT-13)만 test 작성

C) 미포함 — test 없이 진행하고, 검증은 수동 확인으로 대체

X) Other (please describe after [Answer]: tag below)

[Answer]: A

## Question 2
**이번 작업에 포함할 Phase 경계**는 어디까지입니까? (제안서 7절)

A) Phase 0~5 전체 — 안전망부터 프론트엔드 배포까지 (CI/관측성은 후속)

B) Phase 0~6 전체 — CI pipeline과 CloudWatch 알람까지 포함

C) Phase 2~5만 — PO 프롬프트 3종에 차단 요소 보완만 추가 (Phase 0·1 생략)

D) Phase 0~3까지 — 애플리케이션 코드까지만 이번에 하고, 인프라(Phase 4~5)는 다음 반복으로

X) Other (please describe after [Answer]: tag below)

[Answer]: B

## Question 3
**주문 무결성 수정(Phase 1: transaction + 원자적 재고 차감)을 이번에 포함할까요?** (제안서 5.1절)

현재 코드는 재고 검증과 차감이 분리되어 있고 transaction이 없습니다. instance가 2~6개가 되면 애플리케이션 락으로는 막을 수 없어 재고 초과 판매가 실제로 발생할 수 있습니다.

A) 포함 — ASG 도입의 선행 조건으로 취급 (권장)

B) 별도 작업으로 분리 — 이번엔 마이그레이션만, 무결성은 다음 반복

C) 이미 알고 있으며 이번 범위에서 제외 (워크샵 목적상 결함을 남겨둠)

X) Other (please describe after [Answer]: tag below)

[Answer]: A

---

## 섹션 2. 데이터 모델 결정

## Question 4
**금액 정밀도(M-5)를 어떻게 처리할까요?** (제안서 4.1절, 6절)

`pg`는 `NUMERIC`을 JavaScript **문자열**로 반환합니다. 프론트엔드 4개 화면이 `.toFixed(2)`를 호출하므로 그대로 두면 렌더링 중 오류가 납니다.

A) `NUMERIC(12,2)` + 프론트엔드에서 문자열 처리 — 정밀도 근본 해결. 금액 필드 응답 타입이 number → string으로 변경되므로 프론트엔드 수정 필요

B) `NUMERIC(12,2)` + `pg` type parser로 number 변환 — 응답 형식 유지, 코드 변경 최소. 단 부동소수점으로 되돌아가 정밀도 문제 잔존

C) 정수 minor unit(전 단위)으로 저장 — 정밀도 완전 해결. 스키마·로직·표시 계층 모두 변경으로 작업량 가장 큼

D) 현행 유지 — `double precision`으로 옮기고 M-5는 미해결로 남김

X) Other (please describe after [Answer]: tag below)

[Answer]: A

## Question 5
**`DELETE /api/products/:id` 정책을 어떻게 정할까요?** (제안서 4.4절)

PostgreSQL은 foreign key를 실제로 강제하므로, 주문 이력이 있는 상품 삭제가 현재처럼 조용히 성공하지 않고 실패합니다. 정책 결정이 필요합니다.

A) soft delete로 전환 — `deleted_at` 컬럼 추가, 카탈로그 조회에서 제외. 과거 주문의 상품 정보 조회가 계속 동작 (전자상거래 일반적 방식, 권장)

B) 참조된 상품은 삭제 거부 — 409 Conflict 반환

C) `ON DELETE CASCADE` — 상품 삭제 시 관련 주문 항목도 삭제 (주문 이력이 훼손되므로 비권장)

X) Other (please describe after [Answer]: tag below)

[Answer]: A

---

## 섹션 3. 인프라 결정

## Question 6
**rate limit을 어떻게 처리할까요?** (제안서 5.2절)

instance가 N개면 in-memory 카운터가 각자 독립이므로 제한이 20회가 아니라 20×N회가 됩니다. 동시에 ALB 뒤에서는 client IP가 ALB IP로 보여 정상 사용자끼리 공용 버킷을 공유하게 됩니다.

A) ElastiCache(Redis)를 공유 store로 추가 — 앱 수준 제어 유지. 인프라 구성요소와 비용 증가

B) AWS WAF rate-based rule로 엣지에서 처리 — 앱 변경 최소. endpoint별 세밀한 정책은 제한적

C) 둘 다 — WAF로 광범위 차단 + Redis로 auth endpoint 정밀 제어

D) 현행 유지 — `trust proxy`만 설정하고 per-instance 제한을 감수

X) Other (please describe after [Answer]: tag below)

[Answer]: B

## Question 7
**도메인과 ACM 인증서 보유 상황을 알려주세요.** (제안서 3.2절)

CloudFront는 us-east-1 인증서, ALB는 ap-northeast-2 인증서가 각각 필요합니다. PO 명세의 단일 `ACMCertificateArn` 파라미터로는 처리할 수 없습니다.

A) 커스텀 도메인 보유 — 두 리전에 인증서를 발급할 수 있음. 파라미터를 2개로 분리

B) 도메인 없음 — CloudFront 기본 도메인(`*.cloudfront.net`) 사용, ALB는 CloudFront 전용 origin으로 두고 HTTP로 연결하거나 내부용 인증서 사용

C) 도메인은 있으나 아직 인증서 미발급 — 발급 절차부터 포함

X) Other (please describe after [Answer]: tag below)

[Answer]: A

## Question 8
**배포 artifact를 instance에 어떻게 전달할까요?** (제안서 3.3절)

ASG는 scale-out 때마다 새 instance가 스스로 코드를 받아와야 합니다. 기존 `deploy.sh`의 로컬 `scp` 방식은 성립하지 않습니다.

A) CI에서 빌드한 artifact를 S3에 올리고, instance는 다운로드 후 실행만 (권장. `bcrypt` native 컴파일을 부팅 경로에서 제거)

B) S3에 소스 tarball을 올리고 instance 부팅 시 `pnpm install` + build 수행 (단순하지만 scale-out에 수 분 소요)

C) EC2 Image Builder로 AMI 사전 baking (scale-out 가장 빠름, 배포마다 AMI 재생성 필요)

D) CodeDeploy 도입

X) Other (please describe after [Answer]: tag below)

[Answer]: A

---

## 섹션 4. Extension 적용 여부

아래 3개는 AI-DLC extension 적용 여부입니다. **Yes로 선택한 extension의 규칙만** 이후 모든 단계에서 차단 조건(blocking constraint)으로 강제됩니다. No를 선택하면 해당 규칙 파일은 로드되지 않습니다.

## Question 9
**Security Extensions** — 이 프로젝트에 security extension 규칙을 강제하시겠습니까?

A) Yes — 모든 SECURITY 규칙을 blocking constraint로 강제 (운영 등급 애플리케이션에 권장)

B) No — 모든 SECURITY 규칙 생략 (PoC, prototype, 실험용 프로젝트에 적합)

X) Other (please describe after [Answer]: tag below)

[Answer]: B

## Question 10
**Resiliency Extensions** — 이 프로젝트에 resiliency baseline을 적용하시겠습니까?

**이 extension의 성격**: 활성화하면 **AWS Well-Architected Framework(Reliability Pillar)** 와 resilience review 지침에서 도출된 **설계 시점의 방향성 있는 best practice** 모음이 적용됩니다. requirements, design, code를 내결함성, 고가용성, 관측성, 복구 가능성 쪽으로 유도하며, 비즈니스 목표부터 변경 관리, 관측성, 고가용성, 재해 복구, 지속적 개선까지 15개 실무 영역을 다룹니다.

**이 extension이 아닌 것**: 활성화해도 워크로드가 운영 준비 완료 상태가 되지는 않으며, 특정 가용성·RTO·RPO 목표를 인증하거나 보장하지도 않습니다. 좋은 resiliency 의사결정을 초기에 갖추도록 돕는 **출발점**이며, 구축된 시스템에 대한 정식 **AWS Well-Architected Review**를 대체하지 않습니다.

결과물은 완성된 운영 인증 산출물이 아니라, 이후 검증하고 강화해 나갈 **resiliency 태세의 근거 있는 초안**으로 다뤄 주세요.

A) Yes — resiliency baseline을 방향성 있는 best practice 및 설계 시점 지침으로 적용 (비즈니스 크리티컬 워크로드에 권장. 서비스 오픈 전 검증·강화를 전제로 한 정보에 근거한 출발점)

B) No — resiliency baseline 생략 (신뢰성보다 빠른 반복이 중요한 PoC, prototype, 실험용 프로젝트에 적합)

X) Other (please describe after [Answer]: tag below)

[Answer]: B

## Question 11
**Property-Based Testing Extension** — 이 프로젝트에 property-based testing(PBT) 규칙을 강제하시겠습니까?

A) Yes — 모든 PBT 규칙을 blocking constraint로 강제 (비즈니스 로직, 데이터 변환, 직렬화, 상태를 가진 컴포넌트가 있는 프로젝트에 권장)

B) Partial — 순수 함수와 직렬화 round-trip에만 PBT 규칙 적용 (알고리즘 복잡도가 제한적인 프로젝트에 적합)

C) No — 모든 PBT 규칙 생략 (단순 CRUD 애플리케이션, UI 전용 프로젝트, 비즈니스 로직이 거의 없는 얇은 통합 계층에 적합)

X) Other (please describe after [Answer]: tag below)

[Answer]: C

---

## 참고: PO 입력으로 이미 확정된 사항

아래는 다시 묻지 않습니다.

| 항목 | 확정 내용 |
|------|----------|
| 주 목표 | SQLite → PostgreSQL RDS 이관, S3/CloudFront 전환, ALB+ASG 확장 구조, CloudFormation IaC |
| 변경 범위 | Backend + Frontend + 인프라 전체 (신규 `infra/` 포함) |
| 시스템 용도 | 확장 가능한 구조로의 이관을 전제 (실사용 지향) |
| Breaking change | DB 스키마 변경 허용. API 계약은 원칙적으로 유지하되 불가피한 4건은 제안서 6절에 명시 |
| 기존 데이터 | seed 데이터뿐이므로 초기화 가능. 단 상품 이미지 24개는 S3 이관 필요 |
| 리전 | ap-northeast-2 (CloudFront 인증서는 us-east-1) |
| 언어/스택 | TypeScript 유지, Node.js 22, Express, React + Vite |
