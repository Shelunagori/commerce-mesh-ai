CREATE TABLE "mission_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mission_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"session_id" uuid,
	"status" text NOT NULL,
	"detail" text,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mission_authorizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"approved_total_cents" integer NOT NULL,
	"approved_budget_cents" integer,
	"currency" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mission_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mission_id" uuid NOT NULL,
	"item_id" uuid,
	"stage" text NOT NULL,
	"details" jsonb,
	"duration_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mission_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mission_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"requirements" jsonb NOT NULL,
	"status" text DEFAULT 'planned' NOT NULL,
	"session_id" uuid
);
--> statement-breakpoint
CREATE TABLE "mission_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mission_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"selections" jsonb NOT NULL,
	"total_cents" integer NOT NULL,
	"status" text DEFAULT 'proposed' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "purchase_missions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"viewer_id" text NOT NULL,
	"query" text NOT NULL,
	"status" text DEFAULT 'planning' NOT NULL,
	"budget_cents" integer,
	"currency" text DEFAULT 'USD' NOT NULL,
	"requirements" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mission_attempts" ADD CONSTRAINT "mission_attempts_mission_id_purchase_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."purchase_missions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_attempts" ADD CONSTRAINT "mission_attempts_item_id_mission_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."mission_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_attempts" ADD CONSTRAINT "mission_attempts_plan_id_mission_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."mission_plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_attempts" ADD CONSTRAINT "mission_attempts_session_id_checkout_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."checkout_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_authorizations" ADD CONSTRAINT "mission_authorizations_plan_id_mission_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."mission_plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_events" ADD CONSTRAINT "mission_events_mission_id_purchase_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."purchase_missions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_events" ADD CONSTRAINT "mission_events_item_id_mission_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."mission_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_items" ADD CONSTRAINT "mission_items_mission_id_purchase_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."purchase_missions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_items" ADD CONSTRAINT "mission_items_session_id_checkout_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."checkout_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_plans" ADD CONSTRAINT "mission_plans_mission_id_purchase_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."purchase_missions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mission_attempt_plan_item" ON "mission_attempts" USING btree ("plan_id","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mission_authorization_plan" ON "mission_authorizations" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "mission_events_mission" ON "mission_events" USING btree ("mission_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mission_item_position" ON "mission_items" USING btree ("mission_id","position");--> statement-breakpoint
CREATE UNIQUE INDEX "mission_plan_revision" ON "mission_plans" USING btree ("mission_id","revision");