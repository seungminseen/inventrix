# Business Overview

## Business Context Diagram

```mermaid
flowchart LR
    Customer(["Customer"])
    Admin(["Admin / Store Operator"])

    subgraph Inventrix["Inventrix Platform"]
        SF["Storefront<br/>Browse and Order"]
        CAT["Product Catalog<br/>Management"]
        ORD["Order Processing<br/>and Fulfillment"]
        INV["Inventory<br/>and Stock Control"]
        IAM["Authentication<br/>and Authorization"]
        RPT["Reporting<br/>and Analytics"]
    end

    Bedrock["Amazon Bedrock<br/>Nova Canvas<br/>Image Generation"]

    Customer --> SF
    Customer --> IAM
    Admin --> CAT
    Admin --> ORD
    Admin --> INV
    Admin --> RPT
    Admin --> IAM

    SF --> ORD
    ORD --> INV
    CAT --> INV
    ORD --> RPT
    INV --> RPT
    CAT --> Bedrock
```

### Text Alternative

- External actors: Customer, Admin (store operator)
- External system: Amazon Bedrock (Nova Canvas) for AI product image generation
- Internal business capabilities: Storefront, Product Catalog Management, Order Processing, Inventory Control, Authentication/Authorization, Reporting and Analytics
- Customer interacts with Storefront and Authentication
- Admin interacts with Catalog, Orders, Inventory, Reporting and Authentication
- Placing an order draws down inventory; catalog and order activity feed reporting
- Catalog management calls Amazon Bedrock to generate product imagery

## Business Description

- **Business Description**: Inventrix is a single-tenant e-commerce platform that combines a customer-facing virtual storefront with a back-office operations console. Customers register, browse a product catalog, and place orders. Store operators (admins) maintain the catalog, monitor and advance order fulfillment status, track stock levels, and review revenue and inventory analytics. Order totals are computed with a GST (goods and services tax) component at a fixed 10% rate. Product imagery can be produced on demand with a generative AI model rather than sourced manually.

- **Business Transactions**:

  | ID | Business Transaction | Actor | Description |
  |----|---------------------|-------|-------------|
  | BT-01 | Customer Registration | Customer | A new visitor creates an account with email, password and name. The account is always provisioned with the `customer` role and the visitor is immediately authenticated. |
  | BT-02 | User Login | Customer, Admin | An existing user authenticates with email and password and receives a bearer token valid for 7 days. |
  | BT-03 | Browse Product Catalog | Customer (anonymous allowed) | A visitor views all products with name, description, price, image and current stock availability. |
  | BT-04 | View Product Detail | Customer (anonymous allowed) | A visitor views a single product and its stock availability before ordering. |
  | BT-05 | Place Order | Customer | An authenticated customer submits one or more product/quantity line items. The system validates stock, computes subtotal, applies 10% GST, persists the order in `pending` status, records line items, and decrements product stock. |
  | BT-06 | View My Orders | Customer | A customer views their own order history with subtotal, GST, total and current status. |
  | BT-07 | View Order Detail | Customer, Admin | A customer views one of their own orders including line items. An admin may view any order. |
  | BT-08 | Create Product | Admin | An admin adds a new catalog item with name, description, price, initial stock and image URL. |
  | BT-09 | Update Product | Admin | An admin revises an existing catalog item, including its price and stock level. |
  | BT-10 | Delete Product | Admin | An admin removes a catalog item. |
  | BT-11 | Generate Product Image | Admin | An admin requests an AI-generated product photograph from a product name and description. The image is produced by Amazon Bedrock Nova Canvas, stored on the server, and its URL returned for use on the product record. |
  | BT-12 | Manage Order Fulfillment | Admin | An admin advances an order through its lifecycle status: pending, processing, shipped, delivered or cancelled. |
  | BT-13 | View Business Dashboard | Admin | An admin reviews total revenue (excluding cancelled orders), total order count, total product count, low-stock item count, the 10 most recent orders, the top 5 products by units sold, and an order count breakdown by status. |
  | BT-14 | Review Inventory Status | Admin | An admin reviews every product's stock level, sorted lowest first, classified as out_of_stock, low_stock or in_stock. |

- **Business Dictionary**:

  | Term | Meaning in Inventrix |
  |------|---------------------|
  | Product | A sellable catalog item with a name, description, unit price, stock quantity and image URL. |
  | Stock | The on-hand quantity of a product available to sell. Decremented at order placement. |
  | Low Stock | A product with stock strictly less than 10 units. Surfaced as a dashboard metric and an inventory status. |
  | Out of Stock | A product with stock exactly 0. Ordering is blocked in the UI and by stock validation. |
  | Order | A customer purchase comprising one or more order items, with a subtotal, GST amount, total and lifecycle status. |
  | Order Item | A single product/quantity line within an order, capturing the unit price at the time of purchase. |
  | Subtotal | Sum over line items of unit price multiplied by quantity, before tax. |
  | GST | Goods and Services Tax, applied at a hard-coded 10% of subtotal. |
  | Total | Subtotal plus GST. The amount recognised as revenue unless the order is cancelled. |
  | Order Status | One of pending, processing, shipped, delivered, cancelled. Set to pending at creation; only admins may change it. |
  | Revenue | Sum of order totals across all orders whose status is not cancelled. |
  | Admin | A user with the `admin` role, permitted to manage catalog, orders, inventory and view analytics. |
  | Customer | A user with the `customer` role, permitted to browse, order and view their own orders. |

## Component Level Business Descriptions

### packages/api (Backend Service)

- **Purpose**: Owns all business rules and the system of record. Exposes the REST interface consumed by the frontend and serves product images as static content.
- **Responsibilities**:
  - Authenticate users and issue bearer tokens (BT-01, BT-02)
  - Enforce role-based authorization on privileged operations
  - Serve the product catalog to anonymous and authenticated callers (BT-03, BT-04)
  - Validate stock, price orders including GST, persist orders and draw down inventory (BT-05)
  - Scope order visibility to the requesting user unless they are an admin (BT-06, BT-07)
  - Maintain the product catalog (BT-08, BT-09, BT-10)
  - Broker AI image generation and persist the resulting asset (BT-11)
  - Advance order fulfillment status (BT-12)
  - Aggregate revenue, order, product and stock metrics (BT-13, BT-14)
  - Initialise the schema and seed default users and a 24-item catalog on first start

### packages/frontend (Web Application)

- **Purpose**: Presents both the customer storefront and the admin back-office as a single-page application.
- **Responsibilities**:
  - Render the catalog grid and product detail with live stock badges (BT-03, BT-04)
  - Collect credentials and hold the session token and user profile in browser storage (BT-01, BT-02)
  - Submit orders and confirm placement to the customer (BT-05)
  - Present the customer's own order history with tax breakdown (BT-06)
  - Provide admin CRUD forms for products plus an image-generation action (BT-08 to BT-11)
  - Provide the admin order queue with an inline status selector (BT-12)
  - Render the admin KPI dashboard and inventory status table (BT-13, BT-14)
  - Gate routes by authentication and by admin role

### Deployment Scripts (deploy.sh, destroy.sh)

- **Purpose**: Provision and tear down the single-instance AWS hosting environment for a demonstration or workshop deployment.
- **Responsibilities**:
  - Create an EC2 security group, key pair and Amazon Linux 2023 instance
  - Install the Node.js runtime, pnpm, PM2 and nginx via user data
  - Upload, build and start the application under PM2
  - Configure nginx as a TLS-terminating reverse proxy with a self-signed certificate
  - Record deployment identifiers for later cleanup, and delete all provisioned resources on teardown
