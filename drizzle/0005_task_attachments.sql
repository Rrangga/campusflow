CREATE TYPE "public"."attachment_extract_status" AS ENUM('ok', 'empty', 'unsupported', 'failed');--> statement-breakpoint
CREATE TYPE "public"."guide_status" AS ENUM('draft', 'published');--> statement-breakpoint
CREATE TABLE "task_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid,
	"task_id" uuid,
	"uploaded_by" uuid,
	"file_name" varchar(200) NOT NULL,
	"mime" varchar(100) NOT NULL,
	"size_bytes" integer NOT NULL,
	"content" "bytea" NOT NULL,
	"extracted_text" text,
	"extract_status" "attachment_extract_status" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_attachments_one_owner" CHECK (("task_attachments"."assignment_id" is not null) <> ("task_attachments"."task_id" is not null))
);
--> statement-breakpoint
CREATE TABLE "task_guides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"assignment_id" uuid,
	"task_id" uuid,
	"body" text NOT NULL,
	"status" "guide_status" NOT NULL,
	"ai_generated" boolean NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_guides_one_owner" CHECK (("task_guides"."assignment_id" is not null) <> ("task_guides"."task_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "task_attachments" ADD CONSTRAINT "task_attachments_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attachments" ADD CONSTRAINT "task_attachments_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_attachments" ADD CONSTRAINT "task_attachments_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_guides" ADD CONSTRAINT "task_guides_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_guides" ADD CONSTRAINT "task_guides_task_id_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_guides" ADD CONSTRAINT "task_guides_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_attachments_assignment_idx" ON "task_attachments" USING btree ("assignment_id");--> statement-breakpoint
CREATE INDEX "task_attachments_task_idx" ON "task_attachments" USING btree ("task_id");--> statement-breakpoint
CREATE UNIQUE INDEX "task_guides_assignment_unique" ON "task_guides" USING btree ("assignment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "task_guides_task_unique" ON "task_guides" USING btree ("task_id");