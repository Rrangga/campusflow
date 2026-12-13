CREATE TABLE "ai_app_usage" (
	"provider_key" varchar(200) NOT NULL,
	"day" date NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "ai_app_usage_provider_key_day_pk" PRIMARY KEY("provider_key","day")
);
