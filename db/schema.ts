import {
  pgTable,
  text,
  integer,
  timestamp,
  jsonb,
  uuid,
  uniqueIndex,
  index,
  boolean,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
const created = () =>
  timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
export const merchants = pgTable("merchants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull(),
  createdAt: created(),
});
export const merchantCapabilities = pgTable(
  "merchant_capabilities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    merchantId: text("merchant_id")
      .references(() => merchants.id)
      .notNull(),
    protocol: text("protocol").notNull(),
    enabled: boolean("enabled").default(true).notNull(),
  },
  (t) => [
    uniqueIndex("capability_merchant_protocol").on(t.merchantId, t.protocol),
  ],
);
export const products = pgTable(
  "products",
  {
    id: text("id").primaryKey(),
    merchantId: text("merchant_id")
      .references(() => merchants.id)
      .notNull(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    description: text("description").notNull(),
    priceCents: integer("price_cents").notNull(),
    image: text("image").notNull(),
  },
  (t) => [index("products_merchant").on(t.merchantId)],
);
export const productVariants = pgTable("product_variants", {
  id: text("id").primaryKey(),
  productId: text("product_id")
    .references(() => products.id)
    .notNull(),
  color: text("color").notNull(),
  size: text("size").notNull(),
});
export const inventory = pgTable("inventory", {
  variantId: text("variant_id")
    .references(() => productVariants.id)
    .primaryKey(),
  quantity: integer("quantity").notNull(),
});
export const shoppingRequests = pgTable("shopping_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  viewerId: text("viewer_id"),
  query: text("query").notNull(),
  requirements: jsonb("requirements").notNull(),
  createdAt: created(),
});
export const merchantOffers = pgTable("merchant_offers", {
  id: uuid("id").defaultRandom().primaryKey(),
  requestId: uuid("request_id")
    .references(() => shoppingRequests.id)
    .notNull(),
  merchantId: text("merchant_id")
    .references(() => merchants.id)
    .notNull(),
  productId: text("product_id")
    .references(() => products.id)
    .notNull(),
  variantId: text("variant_id")
    .references(() => productVariants.id)
    .notNull(),
  snapshot: jsonb("snapshot").notNull(),
  createdAt: created(),
});
export const checkoutSessions = pgTable(
  "checkout_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    accessToken: text("access_token").notNull(),
    viewerId: text("viewer_id"),
    requestId: uuid("request_id").references(() => shoppingRequests.id),
    expiresAt: timestamp("expires_at", { withTimezone: true }).default(sql`now() + interval '15 minutes'`).notNull(),
    browserSecret: text("browser_secret"),
    merchantId: text("merchant_id")
      .references(() => merchants.id)
      .notNull(),
    productId: text("product_id")
      .references(() => products.id)
      .notNull(),
    variantId: text("variant_id")
      .references(() => productVariants.id)
      .notNull(),
    quantity: integer("quantity").notNull(),
    totalCents: integer("total_cents").notNull(),
    shippingCents: integer("shipping_cents").notNull(),
    currency: text("currency").default("USD").notNull(),
    protocol: text("protocol").notNull(),
    routeReason: text("route_reason").notNull(),
    routeDecision: jsonb("route_decision"),
    executionMode: text("execution_mode").notNull().default("local_sandbox"),
    status: text("status").default("pending_approval").notNull(),
    createdAt: created(),
  },
  (t) => [index("checkout_status").on(t.status), index("checkout_viewer").on(t.viewerId), index("checkout_request").on(t.requestId)],
);
export const purchaseAuthorizations = pgTable(
  "purchase_authorizations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .references(() => checkoutSessions.id)
      .notNull(),
    approvedTotalCents: integer("approved_total_cents").notNull(),
    approvedSnapshot: jsonb("approved_snapshot").notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex("authorization_session").on(t.sessionId)],
);
export const orders = pgTable(
  "orders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .references(() => checkoutSessions.id)
      .notNull(),
    merchantId: text("merchant_id")
      .references(() => merchants.id)
      .notNull(),
    totalCents: integer("total_cents").notNull(),
    status: text("status").notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex("orders_session").on(t.sessionId)],
);
export const paymentTransactions = pgTable(
  "payment_transactions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .references(() => checkoutSessions.id)
      .notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    status: text("status").notNull(),
    amountCents: integer("amount_cents").notNull(),
    createdAt: created(),
  },
  (t) => [uniqueIndex("payment_idempotency").on(t.idempotencyKey)],
);
export const agentExecutionLogs = pgTable(
  "agent_execution_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    requestId: uuid("request_id"),
    sessionId: uuid("session_id"),
    sequence: integer("sequence"),
    stage: text("stage").notNull(),
    durationMs: integer("duration_ms").notNull(),
    provider: text("provider"),
    details: jsonb("details"),
    createdAt: created(),
  },
  (t) => [
    index("logs_request").on(t.requestId),
    index("logs_session").on(t.sessionId),
  ],
);
export const evaluationRuns = pgTable("evaluation_runs", {
  id: uuid("id").defaultRandom().primaryKey(),
  scenario: text("scenario").notNull(),
  protocol: text("protocol").notNull(),
  success: boolean("success").notNull(),
  durationMs: integer("duration_ms").notNull(),
  details: jsonb("details"),
  createdAt: created(),
});
export const requestRateLimits = pgTable("request_rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
});
export const purchaseMissions = pgTable("purchase_missions", {
  id: uuid("id").defaultRandom().primaryKey(), viewerId: text("viewer_id").notNull(),
  query: text("query").notNull(), status: text("status").notNull().default("planning"),
  budgetCents: integer("budget_cents"), currency: text("currency").notNull().default("USD"),
  requirements: jsonb("requirements").notNull(), createdAt: created(),
});
export const missionItems = pgTable("mission_items", {
  id: uuid("id").defaultRandom().primaryKey(), missionId: uuid("mission_id").references(() => purchaseMissions.id).notNull(),
  position: integer("position").notNull(), requirements: jsonb("requirements").notNull(),
  status: text("status").notNull().default("planned"), sessionId: uuid("session_id").references(() => checkoutSessions.id),
}, t => [uniqueIndex("mission_item_position").on(t.missionId, t.position)]);
export const missionPlans = pgTable("mission_plans", {
  id: uuid("id").defaultRandom().primaryKey(), missionId: uuid("mission_id").references(() => purchaseMissions.id).notNull(),
  revision: integer("revision").notNull(), selections: jsonb("selections").notNull(),
  totalCents: integer("total_cents").notNull(), status: text("status").notNull().default("proposed"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), createdAt: created(),
}, t => [uniqueIndex("mission_plan_revision").on(t.missionId, t.revision)]);
export const missionAuthorizations = pgTable("mission_authorizations", {
  id: uuid("id").defaultRandom().primaryKey(), planId: uuid("plan_id").references(() => missionPlans.id).notNull(),
  approvedTotalCents: integer("approved_total_cents").notNull(), approvedBudgetCents: integer("approved_budget_cents"),
  currency: text("currency").notNull(), expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), createdAt: created(),
}, t => [uniqueIndex("mission_authorization_plan").on(t.planId)]);
export const missionAttempts = pgTable("mission_attempts", {
  id: uuid("id").defaultRandom().primaryKey(), missionId: uuid("mission_id").references(() => purchaseMissions.id).notNull(),
  itemId: uuid("item_id").references(() => missionItems.id).notNull(), planId: uuid("plan_id").references(() => missionPlans.id).notNull(),
  sessionId: uuid("session_id").references(() => checkoutSessions.id), status: text("status").notNull(),
  detail: text("detail"), durationMs: integer("duration_ms"), createdAt: created(),
}, t => [uniqueIndex("mission_attempt_plan_item").on(t.planId, t.itemId)]);
export const missionEvents = pgTable("mission_events", {
  id: uuid("id").defaultRandom().primaryKey(), missionId: uuid("mission_id").references(() => purchaseMissions.id).notNull(),
  itemId: uuid("item_id").references(() => missionItems.id), stage: text("stage").notNull(),
  details: jsonb("details"), durationMs: integer("duration_ms"), createdAt: created(),
}, t => [index("mission_events_mission").on(t.missionId)]);
