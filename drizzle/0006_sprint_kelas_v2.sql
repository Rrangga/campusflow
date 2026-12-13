CREATE TYPE "public"."course_mode" AS ENUM('offline', 'online');--> statement-breakpoint
CREATE TYPE "public"."exam_kind" AS ENUM('uts', 'uas', 'quiz');--> statement-breakpoint
CREATE TYPE "public"."leave_request_status" AS ENUM('pending', 'approved', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."student_attendance_status" AS ENUM('hadir', 'izin', 'sakit', 'alpha');--> statement-breakpoint
ALTER TYPE "public"."class_member_role" ADD VALUE 'wakosma' BEFORE 'member';--> statement-breakpoint
CREATE TABLE "course_exams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"kind" "exam_kind" NOT NULL,
	"title" varchar(120) NOT NULL,
	"exam_at" timestamp with time zone,
	"location" varchar(120),
	"notes" varchar(2000),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "course_materials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"meeting_number" smallint NOT NULL,
	"title" varchar(140) NOT NULL,
	"url" varchar(500),
	"file_name" varchar(200),
	"mime" varchar(100),
	"size_bytes" integer,
	"content" "bytea",
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_materials_meeting_range" CHECK ("course_materials"."meeting_number" between 1 and 32),
	CONSTRAINT "course_materials_has_source" CHECK ("course_materials"."url" is not null or "course_materials"."content" is not null)
);
--> statement-breakpoint
CREATE TABLE "student_attendance" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"course_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"meeting_number" smallint NOT NULL,
	"status" "student_attendance_status" NOT NULL,
	"reason" varchar(500),
	"proof_file_name" varchar(200),
	"proof_mime" varchar(100),
	"proof_content" "bytea",
	"request_status" "leave_request_status",
	"recorded_by" uuid,
	"verified_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_attendance_meeting_range" CHECK ("student_attendance"."meeting_number" between 1 and 32)
);
--> statement-breakpoint
ALTER TABLE "class_courses" ADD COLUMN "mode" "course_mode" DEFAULT 'offline' NOT NULL;--> statement-breakpoint
ALTER TABLE "class_courses" ADD COLUMN "meet_url" varchar(500);--> statement-breakpoint
ALTER TABLE "class_courses" ADD COLUMN "max_absences" smallint DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "class_courses" ADD COLUMN "syllabus_file_name" varchar(200);--> statement-breakpoint
ALTER TABLE "class_courses" ADD COLUMN "syllabus_content" "bytea";--> statement-breakpoint
ALTER TABLE "class_courses" ADD COLUMN "syllabus_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "class_courses" ADD COLUMN "weight_uts" smallint;--> statement-breakpoint
ALTER TABLE "class_courses" ADD COLUMN "weight_uas" smallint;--> statement-breakpoint
ALTER TABLE "class_courses" ADD COLUMN "weight_individual" smallint;--> statement-breakpoint
ALTER TABLE "class_courses" ADD COLUMN "weight_group" smallint;--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "semester_end_date" date;--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "total_meetings" smallint DEFAULT 16 NOT NULL;--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "current_meeting" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "logo_mime" varchar(40);--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "logo_content" "bytea";--> statement-breakpoint
ALTER TABLE "classes" ADD COLUMN "logo_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "whatsapp" varchar(20);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_mime" varchar(40);--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_content" "bytea";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "course_exams" ADD CONSTRAINT "course_exams_course_id_class_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."class_courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_exams" ADD CONSTRAINT "course_exams_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_materials" ADD CONSTRAINT "course_materials_course_id_class_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."class_courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_materials" ADD CONSTRAINT "course_materials_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_attendance" ADD CONSTRAINT "student_attendance_course_id_class_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."class_courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_attendance" ADD CONSTRAINT "student_attendance_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_attendance" ADD CONSTRAINT "student_attendance_recorded_by_users_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_attendance" ADD CONSTRAINT "student_attendance_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_exams_course_idx" ON "course_exams" USING btree ("course_id","exam_at");--> statement-breakpoint
CREATE INDEX "course_materials_course_meeting_idx" ON "course_materials" USING btree ("course_id","meeting_number");--> statement-breakpoint
CREATE UNIQUE INDEX "student_attendance_unique" ON "student_attendance" USING btree ("course_id","user_id","meeting_number");--> statement-breakpoint
CREATE INDEX "student_attendance_course_meeting_idx" ON "student_attendance" USING btree ("course_id","meeting_number");