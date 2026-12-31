ALTER TABLE "agent_execution_logs" ADD COLUMN "sequence" integer;--> statement-breakpoint
ALTER TABLE "checkout_sessions" ADD COLUMN "viewer_id" text;--> statement-breakpoint
ALTER TABLE "checkout_sessions" ADD COLUMN "request_id" uuid;--> statement-breakpoint
ALTER TABLE "checkout_sessions" ADD COLUMN "expires_at" timestamp with time zone DEFAULT now() + interval '15 minutes' NOT NULL;--> statement-breakpoint
ALTER TABLE "checkout_sessions" ADD COLUMN "route_decision" jsonb;--> statement-breakpoint
ALTER TABLE "shopping_requests" ADD COLUMN "viewer_id" text;--> statement-breakpoint
ALTER TABLE "checkout_sessions" ADD CONSTRAINT "checkout_sessions_request_id_shopping_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."shopping_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "checkout_viewer" ON "checkout_sessions" USING btree ("viewer_id");--> statement-breakpoint
CREATE INDEX "checkout_request" ON "checkout_sessions" USING btree ("request_id");