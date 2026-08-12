# 컴포넌트 Method Signature

**작성일**: 2026-08-12
**단계**: INCEPTION - Application Design
**주석**: signature와 입출력 수준만 정의합니다. 상세 business rule(검증 규칙 세부, 상태 전이 정책 등)은 Functional Design에서 unit별로 확정합니다. signature는 TypeScript 표기이며 확정본이 아닌 설계 의도입니다.

---

## 1. Config

```ts
interface AppConfig {
  port: number;
  jwtSecret: string;            // 부재 시 startup 실패
  database: {
    host: string; port: number; name: string; user: string; password: string;
  };
  s3: { bucketName: string; region: string };
  cloudfrontUrl?: string;
  allowedOrigins: string[];
}

loadConfig(): AppConfig        // startup 1회, 필수값 검증, 실패 시 throw/exit
```

## 2. Database

```ts
query<T>(sql: string, params?: unknown[]): Promise<T[]>
getClient(): Promise<PoolClient>
withTransaction<T>(fn: (client: PoolClient) => Promise<T>): Promise<T>  // FR-13
```

## 3. Repositories

### UserRepository
```ts
findByEmail(email: string): Promise<UserRow | null>
findById(id: number): Promise<UserRow | null>
create(input: { email: string; passwordHash: string; name: string; role: 'customer' }): Promise<{ id: number }>  // RETURNING id, FR-10
```

### ProductRepository
```ts
findAllActive(): Promise<ProductRow[]>                 // deleted_at IS NULL, FR-8d
findById(id: number): Promise<ProductRow | null>
create(input: ProductInput): Promise<ProductRow>       // RETURNING *
update(id: number, input: ProductInput): Promise<ProductRow | null>
softDelete(id: number): Promise<void>                  // deleted_at = now(), D-5
// 원자적 재고 차감 (FR-14). 영향 행 0이면 재고 부족.
decrementStock(client: PoolClient, id: number, qty: number): Promise<boolean>
findByIdForUpdate(client: PoolClient, id: number): Promise<ProductRow | null>
```

### OrderRepository
```ts
createOrder(client: PoolClient, o: { userId: number; subtotal: string; gst: string; total: string; status: string }): Promise<{ id: number }>  // RETURNING id
addOrderItem(client: PoolClient, item: { orderId: number; productId: number; quantity: number; price: string }): Promise<void>
findForUser(userId: number): Promise<OrderRow[]>
findAllWithUser(): Promise<OrderRow[]>                 // admin, JOIN users
findByIdWithItems(id: number): Promise<OrderWithItems | null>
updateStatus(id: number, status: string): Promise<void>
```

### AnalyticsRepository
```ts
getDashboardSummary(): Promise<{ totalRevenue: string; totalOrders: number; totalProducts: number; lowStockItems: number }>
getRecentOrders(limit: number): Promise<RecentOrderRow[]>
getTopProducts(limit: number): Promise<TopProductRow[]>
getOrdersByStatus(): Promise<{ status: string; count: number }[]>
getInventoryStatus(): Promise<InventoryRow[]>
```

> 금액 컬럼은 `NUMERIC`이며 `pg`가 문자열로 반환하므로 반환 타입은 `string`(D-4, FR-2a).

## 4. OrderService

```ts
// 재고 검증 + 가격/GST 계산 + 주문/항목 저장 + 원자적 재고 차감을 단일 transaction으로 (FR-12~15)
createOrder(userId: number, items: { productId: number; quantity: number }[]): Promise<OrderSummary>
updateOrderStatus(orderId: number, status: string): Promise<{ id: number; status: string }>  // 상태 검증은 Functional Design
```

## 5. ImageGenerator Service

```ts
generateProductImage(productName: string, description: string): Promise<{ imageUrl: string }>  // FR-20, FR-23
```

## 6. Middleware / Utilities

```ts
// middleware
authenticate(req, res, next): void
requireAdmin(req, res, next): void
validate(schema: ZodSchema, target: 'body' | 'params' | 'query'): RequestHandler  // FR-16
errorHandler(err, req, res, next): void                                           // FR-19, { error }
requestContext(req, res, next): void                                              // request id
asyncHandler(fn): RequestHandler                                                  // FR-6

// utils
passwordHasher.hash(plain: string): Promise<string>       // bcryptjs, Q5=A
passwordHasher.compare(plain: string, hash: string): Promise<boolean>
token.sign(payload): string
token.verify(token: string): TokenClaims
logger.info/warn/error(msg, meta?): void                  // 구조적 JSON, request id
imageStorage.upload(key: string, body: Buffer, contentType: string): Promise<string>  // S3, URL 반환
```

## 7. Health Controller

```ts
getHealth(req, res): void      // 200 항상, DB 미검사 (liveness, FR-3)
getReady(req, res): Promise<void>  // DB ping 후 200/503 (readiness, FR-4)
```

## 8. Frontend

### apiClient
```ts
apiClient.get<T>(path: string): Promise<T>
apiClient.post<T>(path: string, body: unknown): Promise<T>
apiClient.put<T>(path: string, body: unknown): Promise<T>
apiClient.patch<T>(path: string, body: unknown): Promise<T>
apiClient.delete(path: string): Promise<void>
// 내부: VITE_API_URL 결합, Authorization 부착, res.ok 검사, 401 시 로그아웃+redirect
```

### money 유틸
```ts
formatMoney(value: string | number): string   // 소수점 2자리, 문자열 입력 안전 (FR-25)
```

### AuthContext (수정)
```ts
login(email: string, password: string): Promise<void>     // apiClient 사용
register(email: string, password: string, name: string): Promise<void>
logout(): void
```
