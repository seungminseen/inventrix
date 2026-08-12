# Application Design (통합 문서)

**작성일**: 2026-08-12
**단계**: INCEPTION - Application Design
**프로젝트**: Inventrix 확장형 아키텍처 마이그레이션

이 문서는 `components.md`, `component-methods.md`, `services.md`, `component-dependency.md`를 통합한 개요입니다. 상세는 각 문서를 참조하세요.

---

## 1. 설계 결정 요약 (근거)

| # | 결정 | 답변 | 요구 |
|---|------|------|------|
| 계층 추출 | orders만 service, 나머지는 handler + repository | Q1=A | FR-12 |
| DB 추상화 | resource별 repository 패턴 | Q2=A | NFR-TEST-2 |
| 입력 검증 | Zod | Q3=A | FR-16 |
| 설정/secret | 중앙 typed config 모듈, startup 검증 | Q4=A | FR-30~32 |
| 해싱 | bcryptjs | Q5=A | A-1 |
| migration | node-pg-migrate | Q6=A | FR-11 |
| frontend | apiClient만, 타입 로컬 | Q7=A | FR-26 |
| 오류 형식 | `{ "error": "message" }` 유지 | Q8=A | FR-19 |

## 2. 아키텍처 계층 (backend)

```
요청
  → middleware (requestContext → [rate limit은 WAF] → validate → authenticate/requireAdmin)
  → route handler (asyncHandler로 래핑)
      → OrderService (orders만)  또는  repository 직접 (auth/products/analytics)
          → repository (SQL 소유)
              → Database (pg Pool, withTransaction)
                  → RDS PostgreSQL
  → errorHandler (전역, 최종)
```

- SQL은 repository에만 존재. route는 pg를 직접 만지지 않음.
- service는 orchestration이 필요한 orders와 image에만.
- 모든 async handler는 asyncHandler로 감싸 rejection을 errorHandler로 전파.
- 설정은 config에서만 읽고 `process.env` 직접 접근 금지.

## 3. 컴포넌트 목록 (요약)

- **신규**: config, Repositories(User/Product/Order/Analytics), OrderService, middleware(errorHandler/validate/requestContext/asyncHandler), utils(logger/imageStorage/passwordHasher(bcryptjs)/validationSchemas), health controller, migrations, apiClient, formatMoney
- **수정**: db.ts(pg 재작성), authenticate/requireAdmin, 전 routes(async·repository화), imageGenerator(S3), AuthContext, pages
- **제거/교체**: better-sqlite3, express.static 이미지 서빙, in-memory rate limit, bcrypt→bcryptjs

상세: `components.md`.

## 4. 핵심 method (요약)

- `Database.withTransaction(fn)` — 주문 무결성의 기반 (FR-13)
- `ProductRepository.decrementStock(client, id, qty)` — 원자적 재고 차감, 영향 행 0이면 부족 (FR-14)
- `OrderService.createOrder(userId, items)` — 검증·가격·GST·저장·차감 orchestration (FR-12)
- `ImageGenerator.generateProductImage(name, desc)` — Nova Canvas + S3 (FR-20)
- `config.loadConfig()` — startup 검증, 필수값 부재 시 종료 (FR-32)
- frontend `apiClient.*` — 단일 진입점, res.ok·401 처리 (FR-26)
- frontend `formatMoney(value)` — 문자열 금액 안전 표시 (FR-25)

상세 signature: `component-methods.md`.

## 5. service orchestration (요약)

- **OrderService.createOrder**: `withTransaction` 안에서 상품 조회 → 원자적 차감 → (부족 시 rollback) → 주문/항목 insert → commit. 다중 instance 동시성에서 oversell 방지 (NFR-REL-2).
- **ImageGenerator**: Bedrock 호출 → 성공 시 S3 업로드 → URL 반환. 실패는 throw → errorHandler 500.
- auth/products/analytics/health: service 없이 handler가 repository/util 직접 사용.

상세 sequence: `services.md`.

## 6. 의존성 (요약)

- 단방향: route → service/repository → Database. 순환 없음.
- 횡단: config(설정), logger(로깅), token(인증), WAF(rate limit, 앱 외부).
- frontend: pages/AuthContext → apiClient → API. 직접 fetch 없음.

상세 그래프·런타임 통신: `component-dependency.md`.

## 7. Functional Design으로 이관할 상세 항목

Application Design 범위를 벗어나 다음 단계에서 확정:

- PostgreSQL DDL 컬럼 정의, index, enum/CHECK 구체화 (FR-8)
- 주문 상태 전이 정책과 취소 시 재고 복원 여부 (FR-17, FR-18)
- Zod schema 필드별 규칙 (FR-16)
- 상품 update 시 stock 덮어쓰기 처리(M-6) 등 세부 business rule
- Secrets Manager 값의 env 주입 방식 (Infrastructure Design)

## 8. 요구사항 커버리지 (Application Design 관점)

| 요구 | 반영 컴포넌트 |
|------|--------------|
| FR-3/FR-4 health/ready | health controller |
| FR-5~7 pg 전환 | Database, repositories, config |
| FR-12~15 주문 무결성 | OrderService, ProductRepository.decrementStock, Database.withTransaction |
| FR-16~19 검증·오류 | validate, errorHandler, asyncHandler |
| FR-20~23 S3 이미지 | ImageGenerator, imageStorage |
| FR-25~29 frontend | apiClient, formatMoney |
| FR-30~33 설정·CORS | config |
| FR-52 로깅 | logger, requestContext |
| NFR-TEST-2 테스트 seam | Database 주입, repository mock |

인프라(FR-34~50)의 논리 컴포넌트는 식별만 하고 상세는 Infrastructure Design에서 다룹니다.
