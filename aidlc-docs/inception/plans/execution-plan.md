# 실행 계획 (Execution Plan)

**작성일**: 2026-08-12
**프로젝트**: Inventrix 확장형 아키텍처 마이그레이션
**상태**: 사용자 승인 대기

---

## 상세 분석 요약

### Transformation Scope (Brownfield)

- **Transformation 유형**: Architectural + Infrastructure 전환. 단일 컴포넌트 변경이 아니라 배포 모델 자체가 바뀐다(단일 EC2 + SQLite 파일 → ALB + ASG + RDS PostgreSQL Multi-AZ + S3/CloudFront).
- **주요 변경**:
  - persistence engine 교체 (SQLite → PostgreSQL, 동기 → async)
  - 상태 외부화 (로컬 파일 이미지 → S3, in-memory rate limit → WAF)
  - 명령형 shell 배포 → CloudFormation IaC
  - 주문 무결성 확보 (transaction + 원자적 재고 차감)
  - test 안전망 신규 구축
- **관련 컴포넌트**: `packages/api`(전면 수정), `packages/frontend`(금액 렌더링·apiClient 수정), 신규 `infra/`(CloudFormation), 신규 CI pipeline, 신규 test suite.

### 변경 영향 평가 (Change Impact Assessment)

| 영역 | 영향 | 설명 |
|------|------|------|
| User-facing 변경 | 예 (경미) | 14개 transaction 동작은 보존. 금액 필드 응답 타입 number→string(FR-2a), `created_at` 형식 변경(FR-2b) 등 4건은 frontend 함께 수정으로 흡수 |
| 구조 변경 | 예 | 배포 토폴로지 전면 전환, 주문 로직의 domain 계층 추출 |
| 데이터 모델 변경 | 예 | SQLite → PostgreSQL DDL, `NUMERIC(12,2)`, FK 강제, `deleted_at`, index 4종 |
| API 변경 | 예 (제한적) | 경로·method·요청 형식 유지, 응답 형식 4건 변경(FR-2), `/health`·`/ready` 신규 추가 |
| NFR 영향 | 예 (큼) | 보안(C-1/C-2/C-3), 신뢰성(Multi-AZ, 무결성), 성능(수평 확장), 관측성(logging, 알람) 전반 |

### 컴포넌트 관계 (Brownfield)

```mermaid
flowchart TD
    subgraph App["Application"]
        API["packages/api<br/>Major 변경"]
        FE["packages/frontend<br/>Minor 변경"]
    end
    subgraph New["신규 구성요소"]
        INFRA["infra/<br/>CloudFormation"]
        TEST["test suite<br/>characterization + unit"]
        CI["CI pipeline"]
    end
    subgraph Cloud["AWS 런타임 의존성"]
        RDS[("RDS PostgreSQL")]
        S3[("S3 buckets")]
        CF["CloudFront"]
        WAF["AWS WAF"]
        SM["Secrets Manager"]
        BR["Bedrock Nova Canvas"]
    end

    FE -->|HTTP /api| API
    API --> RDS
    API --> S3
    API --> SM
    API --> BR
    CF --> FE
    CF --> S3
    CF -->|/api/*| API
    WAF --> CF
    INFRA -.->|provisions| RDS
    INFRA -.->|provisions| S3
    INFRA -.->|provisions| CF
    INFRA -.->|provisions| WAF
    INFRA -.->|provisions| SM
    TEST -.->|validates| API
    CI -.->|builds, tests, deploys| INFRA
```

**텍스트 대안**: frontend는 HTTP로 api를 호출한다. api는 RDS, S3, Secrets Manager, Bedrock에 의존한다. CloudFront는 frontend와 S3 이미지를 서빙하고 `/api/*`를 api로 프록시하며 WAF가 그 앞에 붙는다. `infra/`(CloudFormation)가 RDS·S3·CloudFront·WAF·Secrets Manager를 프로비저닝한다. test suite가 api를 검증하고, CI가 빌드·테스트·배포를 수행한다.

컴포넌트별 변경 성격:

| 컴포넌트 | 변경 유형 | 사유 | 우선순위 |
|----------|----------|------|----------|
| test suite (신규) | Major | 마이그레이션 검증의 선행 조건 | Critical |
| packages/api | Major (breaking 내부) | persistence·async·무결성·설정·이미지 전면 | Critical |
| packages/frontend | Minor | 금액 문자열 처리, apiClient, env | Important |
| infra/ (신규) | Major | 전체 토폴로지 IaC | Critical |
| CI pipeline (신규) | Minor | 게이트·artifact 게시 | Important |

### 리스크 평가 (Risk Assessment)

- **리스크 수준**: High. system-wide 영향, persistence engine 교체, 무상태화, 신규 다중 AZ 토폴로지를 test coverage 0%인 코드베이스 위에서 수행.
- **Rollback 복잡도**: Moderate~Difficult. phase별 독립 배포·되돌림을 원칙으로 하여 완화. RDS/S3에 snapshot 보존 정책(FR-50)으로 데이터 손실 방지.
- **Testing 복잡도**: Complex. Phase 0의 characterization test가 마이그레이션 전후 동등성을 증명하는 핵심 게이트.

---

## Workflow 시각화

```mermaid
flowchart TD
    Start(["User Request"])

    subgraph INCEPTION["INCEPTION PHASE"]
        WD["Workspace Detection<br/><b>COMPLETED</b>"]
        RE["Reverse Engineering<br/><b>COMPLETED</b>"]
        RA["Requirements Analysis<br/><b>COMPLETED</b>"]
        US["User Stories<br/><b>SKIP</b>"]
        WP["Workflow Planning<br/><b>COMPLETED</b>"]
        AD["Application Design<br/><b>EXECUTE</b>"]
        UG["Units Generation<br/>Planning + Generation<br/><b>EXECUTE</b>"]
    end

    subgraph CONSTRUCTION["CONSTRUCTION PHASE"]
        FD["Functional Design<br/><b>EXECUTE</b>"]
        NFRA["NFR Requirements<br/><b>EXECUTE</b>"]
        NFRD["NFR Design<br/><b>EXECUTE</b>"]
        ID["Infrastructure Design<br/><b>EXECUTE</b>"]
        CG["Code Generation<br/>Planning + Generation<br/><b>EXECUTE</b>"]
        BT["Build and Test<br/><b>EXECUTE</b>"]
    end

    subgraph OPERATIONS["OPERATIONS PHASE"]
        OPS["Operations<br/><b>PLACEHOLDER</b>"]
    end

    Start --> WD
    WD --> RE
    RE --> RA
    RA --> WP
    WP --> AD
    AD --> UG
    UG --> FD
    FD --> NFRA
    NFRA --> NFRD
    NFRD --> ID
    ID --> CG
    CG --> BT
    BT --> OPS
    BT --> End(["Complete"])

    style WD fill:#4CAF50,stroke:#1B5E20,stroke-width:3px,color:#fff
    style RE fill:#4CAF50,stroke:#1B5E20,stroke-width:3px,color:#fff
    style RA fill:#4CAF50,stroke:#1B5E20,stroke-width:3px,color:#fff
    style WP fill:#4CAF50,stroke:#1B5E20,stroke-width:3px,color:#fff
    style CG fill:#4CAF50,stroke:#1B5E20,stroke-width:3px,color:#fff
    style BT fill:#4CAF50,stroke:#1B5E20,stroke-width:3px,color:#fff
    style AD fill:#FFA726,stroke:#E65100,stroke-width:3px,stroke-dasharray: 5 5,color:#000
    style UG fill:#FFA726,stroke:#E65100,stroke-width:3px,stroke-dasharray: 5 5,color:#000
    style FD fill:#FFA726,stroke:#E65100,stroke-width:3px,stroke-dasharray: 5 5,color:#000
    style NFRA fill:#FFA726,stroke:#E65100,stroke-width:3px,stroke-dasharray: 5 5,color:#000
    style NFRD fill:#FFA726,stroke:#E65100,stroke-width:3px,stroke-dasharray: 5 5,color:#000
    style ID fill:#FFA726,stroke:#E65100,stroke-width:3px,stroke-dasharray: 5 5,color:#000
    style US fill:#BDBDBD,stroke:#424242,stroke-width:2px,stroke-dasharray: 5 5,color:#000
    style OPS fill:#BDBDBD,stroke:#424242,stroke-width:2px,stroke-dasharray: 5 5,color:#000
    style INCEPTION fill:#BBDEFB,stroke:#1565C0,stroke-width:3px,color:#000
    style CONSTRUCTION fill:#C8E6C9,stroke:#2E7D32,stroke-width:3px,color:#000
    style OPERATIONS fill:#FFF59D,stroke:#F57F17,stroke-width:3px,color:#000
    style Start fill:#CE93D8,stroke:#6A1B9A,stroke-width:3px,color:#000
    style End fill:#CE93D8,stroke:#6A1B9A,stroke-width:3px,color:#000

    linkStyle default stroke:#333,stroke-width:2px
```

### 텍스트 대안

- INCEPTION: Workspace Detection(완료) → Reverse Engineering(완료) → Requirements Analysis(완료) → User Stories(SKIP) → Workflow Planning(완료) → Application Design(EXECUTE) → Units Generation(EXECUTE)
- CONSTRUCTION: unit별로 Functional Design → NFR Requirements → NFR Design → Infrastructure Design → Code Generation을 돌고, 전체 unit 완료 후 Build and Test(EXECUTE)
- OPERATIONS: Operations(placeholder)

---

## 실행할 단계 (Phases to Execute)

### INCEPTION PHASE
- [x] Workspace Detection (COMPLETED)
- [x] Reverse Engineering (COMPLETED)
- [x] Requirements Analysis (COMPLETED)
- [x] User Stories (SKIP)
  - **사유**: 기존 시스템의 migration/refactor이며 사용자 대상 신규 기능이 없다. transaction 집합(BT-01~14)이 이미 확정·문서화되어 story가 새로 밝힐 내용이 적다. 사용자가 opt-in하지 않음.
- [x] Workflow Planning (IN PROGRESS)
- [ ] Application Design - **EXECUTE**
  - **사유**: 주문 로직의 domain 계층 추출(FR-12), 신규 인프라 토폴로지, `apiClient`, config/validation 계층 등 신규 컴포넌트와 메서드 정의가 필요.
- [ ] Units Generation - **EXECUTE**
  - **사유**: 제안서의 6-phase 로드맵이 자연스러운 unit 분해가 된다. 여러 package와 IaC가 함께 바뀌므로 구조적 분해가 필요.

### CONSTRUCTION PHASE (unit별 반복)
- [ ] Functional Design - **EXECUTE**
  - **사유**: 신규 데이터 모델(PostgreSQL DDL, soft delete, 금액 타입), 주문 무결성 로직, 검증 규칙의 상세 설계 필요.
- [ ] NFR Requirements - **EXECUTE**
  - **사유**: 성능(수평 확장), 보안(Secrets Manager, WAF, IAM), 신뢰성(Multi-AZ) 요구가 명확히 존재하며 tech stack 선택(pg, bcryptjs 여부 등)이 필요.
- [ ] NFR Design - **EXECUTE**
  - **사유**: NFR Requirements가 실행되므로 해당 패턴(connection pool, transaction, 무상태화, logging)의 설계 반영 필요.
- [ ] Infrastructure Design - **EXECUTE**
  - **사유**: CloudFormation으로 VPC/ALB/ASG/RDS/S3/CloudFront/WAF/Secrets Manager 매핑 필요. 이번 작업의 큰 축.
- [ ] Code Generation - **EXECUTE** (ALWAYS)
  - **사유**: 구현 계획 및 코드 생성 필요.
- [ ] Build and Test - **EXECUTE** (ALWAYS)
  - **사유**: 빌드, 테스트, 통합 검증 필요.

### OPERATIONS PHASE
- [ ] Operations - PLACEHOLDER
  - **사유**: 향후 배포·모니터링 workflow용 placeholder.

---

## Unit 업데이트 전략 (Multi-Module Coordination)

- **업데이트 접근**: Sequential (phase 간 의존성 존재), phase 내부는 부분 병렬 가능.
- **Critical Path**: Phase 0(test) → Phase 1(무결성) → Phase 2(PostgreSQL) → Phase 3(무상태화) → Phase 4(infra) → Phase 5(frontend). Phase 6(CI/관측성)은 Phase 4 이후 병렬 가능.
- **Coordination Point**:
  - Phase 2의 응답 형식 변경(FR-2a)과 Phase 5의 frontend 금액 처리는 **함께 배포**되어야 한다(R-2).
  - Phase 4 인프라의 IAM role·Secrets Manager는 Phase 2·3의 앱 변경(DB 자격증명·S3 접근)이 런타임에 성립하기 위한 전제.
- **Testing Checkpoint**:
  - Phase 0 종료 시 characterization test green (SQLite 기준)
  - Phase 2 종료 시 동일 test가 PostgreSQL에서 green
  - Phase 3 종료 시 다중 instance 동시성에서 무결성 유지 확인
- **Rollback 전략**: 각 phase는 독립 배포·되돌림 가능. RDS/S3 snapshot 보존 정책(FR-50)으로 데이터 보호.

### 제안 Unit 경계 (Units Generation에서 확정 예정)

| Unit | 대응 Phase | 범위 | 의존 |
|------|-----------|------|------|
| U0 test 안전망 | Phase 0 | characterization test, test seam, JWT_SECRET 필수화, 계정 seed 분리 | 없음 |
| U1 주문 무결성 | Phase 1 | domain 추출, transaction, 원자적 재고, 입력 검증, error handler, logging | U0 |
| U2 PostgreSQL 이관 | Phase 2 | pg 전환, schema.sql, seed.sql, migration, index | U1 |
| U3 무상태화 | Phase 3 | S3 이미지, health/ready, trust proxy, config 외부화 | U2 |
| U4 인프라 | Phase 4 | CloudFormation 전체 + IAM + Secrets Manager + WAF | U3 |
| U5 frontend | Phase 5 | apiClient, 금액 문자열, env, build, 배포 스크립트 | U2 (배포는 U2와 동시) |
| U6 CI/관측성 | Phase 6 | CI pipeline, CloudWatch 알람, linter/formatter | U4 |

---

## 예상 규모

- **실행 단계 수**: INCEPTION 잔여 2개(Application Design, Units Generation) + CONSTRUCTION unit별 설계·구현 + Build and Test
- **제안 Unit 수**: 7개 (U0~U6)
- **성격**: 대규모, 다단계. phase/unit 단위로 순차 전달하며 각 단위는 독립 배포·검증 가능하도록 구성.

---

## 성공 기준 (Success Criteria)

- **주 목표**: Inventrix를 무결성이 보장되는 수평 확장형 AWS 아키텍처로 마이그레이션하고, 14개 business transaction을 보존한다.
- **핵심 산출물**:
  - PostgreSQL 기반 stateless `packages/api` (transaction·검증·error handling·logging 포함)
  - 금액 문자열 처리와 `apiClient`가 반영된 `packages/frontend`
  - `infra/template.yaml` + 환경별 parameter (IAM·Secrets Manager·WAF 포함)
  - characterization + unit test suite, CI pipeline
- **품질 게이트**:
  - Phase 0 test가 마이그레이션 전후 동등성 증명
  - Critical 3건(C-1/C-2/C-3)과 High 무결성 2건(H-1/H-2) 해소 확인
  - CloudFormation template 검증(cfn-lint) 통과
- **통합 테스트**: frontend + api + RDS + S3 + CloudFront 연동 동작 확인
- **운영 준비**: CloudWatch logging·알람 동작, liveness/readiness 분리로 RDS 장애 연쇄 방지 확인
