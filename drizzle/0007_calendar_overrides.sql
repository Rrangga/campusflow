CREATE TYPE "public"."calendar_override_kind" AS ENUM('holiday', 'uts', 'uas', 'quiz', 'reschedule');--> statement-breakpoint
CREATE TABLE "course_calendar_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"date" date NOT NULL,
	"kind" "calendar_override_kind" NOT NULL,
	"meeting_number" smallint,
	"note" varchar(200),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_calendar_overrides_meeting_range" CHECK ("course_calendar_overrides"."meeting_number" is null or "course_calendar_overrides"."meeting_number" between 1 and 32)
);
--> statement-breakpoint
ALTER TABLE "course_exams" ADD COLUMN "meeting_number" smallint;--> statement-breakpoint
ALTER TABLE "course_calendar_overrides" ADD CONSTRAINT "course_calendar_overrides_course_id_class_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."class_courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_calendar_overrides" ADD CONSTRAINT "course_calendar_overrides_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "course_calendar_overrides_course_date_unique" ON "course_calendar_overrides" USING btree ("course_id","date");--> statement-breakpoint
CREATE INDEX "course_calendar_overrides_course_idx" ON "course_calendar_overrides" USING btree ("course_id","date");