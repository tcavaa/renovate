ALTER TYPE "public"."plan_usage_kind" ADD VALUE 'generation';--> statement-breakpoint
ALTER TABLE "payments" ADD COLUMN "plan_credit" numeric(12, 2);--> statement-breakpoint
CREATE INDEX "checkouts_project_idx" ON "checkouts" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "orders_project_idx" ON "orders" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "plan_usage_kind_created_idx" ON "plan_usage" USING btree ("kind","created_at");