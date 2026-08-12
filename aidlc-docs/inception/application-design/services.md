# Service 정의와 Orchestration

**작성일**: 2026-08-12
**단계**: INCEPTION - Application Design
**설계 원칙**: service 계층은 orchestration이 필요한 곳에만 둔다(Q1=A). 현재 명시적 service가 필요한 영역은 주문(transaction orchestration)과 이미지 생성(외부 호출 + 저장)뿐이다. auth/products/analytics는 route handler가 repository를 직접 호출한다.

---

## 1. OrderService

### 책임
주문 생성과 상태 변경의 business orchestration. route handler에서 분리하여 단독 test가 가능하도록 한다(FR-12).

### createOrder orchestration (FR-13, FR-14)

```mermaid
sequenceDiagram
    participant H as orders route handler
    participant V as validate (Zod)
    participant S as OrderService
    participant DB as Database.withTransaction
    participant PR as ProductRepository
    participant OR as OrderRepository

    H->>V: 요청 body 검증 (items 비어있지 않음, quantity 양수)
    V-->>H: 검증 통과
    H->>S: createOrder(userId, items)
    S->>DB: withTransaction 시작
    loop 각 item
        DB->>PR: findByIdForUpdate(client, productId)
        PR-->>DB: product row
        S->>S: subtotal 누적 (서버 가격 기준)
        DB->>PR: decrementStock(client, productId, qty)
        alt 영향 행 0 (재고 부족)
            PR-->>S: false
            S->>DB: rollback
            S-->>H: 재고 부족 오류
        end
    end
    S->>S: gst = subtotal * 0.1, total = subtotal + gst
    DB->>OR: createOrder(client, ...) RETURNING id
    loop 각 item
        DB->>OR: addOrderItem(client, ...)
    end
    DB-->>S: commit
    S-->>H: OrderSummary
    H-->>H: 201 응답
```

**텍스트 대안**: handler가 Zod로 요청을 검증한 뒤 OrderService.createOrder를 호출한다. service는 `withTransaction` 안에서 각 상품을 조회하고 원자적 `decrementStock`으로 차감한다. 영향 행이 0이면 재고 부족으로 rollback한다. 모든 항목 처리 후 subtotal에 10% GST를 더해 주문과 항목을 insert하고 commit한다. 이로써 다중 instance 동시성에서도 oversell과 부분 주문이 방지된다(NFR-REL-2).

### updateOrderStatus
- status 값 검증(허용 enum) 후 `OrderRepository.updateStatus` 호출. 상태 전이 정책의 세부(예: delivered→pending 허용 여부, 취소 시 재고 복원 여부 FR-18)는 Functional Design에서 확정.

---

## 2. ImageGenerator Service

### 책임
Bedrock Nova Canvas 호출과 결과 이미지의 S3 저장 orchestration(FR-20, FR-23).

```mermaid
sequenceDiagram
    participant H as products route handler
    participant S as ImageGenerator
    participant BR as Bedrock
    participant ST as imageStorage (S3)

    H->>S: generateProductImage(name, description)
    S->>BR: InvokeModel nova-canvas
    alt 오류
        BR-->>S: error
        S-->>H: throw (errorHandler가 500)
    else 성공
        BR-->>S: base64 PNG
        S->>ST: upload(key, buffer, image/png)
        ST-->>S: URL (/images/<key> 또는 CloudFront URL)
        S-->>H: { imageUrl }
    end
```

**텍스트 대안**: handler가 ImageGenerator를 호출하면 service가 Nova Canvas를 호출하고, 성공 시 디코딩한 PNG를 imageStorage로 S3에 업로드한 뒤 URL을 반환한다. 실패는 throw되어 global errorHandler가 500으로 처리한다(FR-19). URL은 기존 상대 경로 형식 `/images/<key>`를 유지하고 CloudFront가 `/images/*`를 이미지 버킷으로 매핑한다(FR-23).

---

## 3. Route Handler 직접 처리 영역 (service 없음)

Q1=A에 따라 아래는 별도 service 없이 handler가 repository/util을 직접 호출한다.

| 영역 | handler가 사용하는 것 | 비고 |
|------|----------------------|------|
| auth | UserRepository, passwordHasher, token | login/register. 로직이 단순해 orchestration 불필요 |
| products (image 제외) | ProductRepository | list/get/create/update/softDelete |
| analytics | AnalyticsRepository | dashboard/inventory, 읽기 전용 집계 |
| health | Database(ping) | /ready에서 DB 확인 |

향후 이들 영역이 복잡해지면 service를 추가할 수 있으나 이번 범위에서는 불필요(과도한 추상화 회피, Q1=A 취지).

---

## 4. 횡단 관심사 orchestration

| 관심사 | 처리 위치 | 요구 |
|--------|----------|------|
| 인증/인가 | authenticate, requireAdmin middleware (route별 체인) | 기존 유지 |
| 입력 검증 | validate(schema) middleware, handler 이전 | FR-16 |
| 오류 처리 | errorHandler (전역, 마지막 middleware) + asyncHandler | FR-19 |
| 로깅/추적 | requestContext + logger | FR-52 |
| rate limit | WAF (엣지), 앱 외부 | FR-47, D-6 |
| 설정 | config (startup 1회 로드·검증) | FR-30~32 |
