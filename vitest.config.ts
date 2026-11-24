import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Tests run inside the real Workers runtime (workerd) with a local D1 database,
// so the SQL in src/db.ts is exercised for real. Only the mailer is mocked.
export default defineConfig(async () => {
  const migrations = await readD1Migrations("./migrations");
  return {
    plugins: [
      cloudflareTest({
        wrangler: { configPath: "./wrangler.toml" },
        miniflare: {
          bindings: {
            TEST_MIGRATIONS: migrations,
            // Fixed test values so tests never depend on your .dev.vars.
            LETTER_KEY: "dGVzdC1rZXktb25seS1mb3ItdW5pdC10ZXN0cyEhISE=", // 32 bytes, tests only
            MY_EMAIL: "me@example.com",
            RESEND_API_KEY: "re_test_not_used",
            MAIL_FROM: "Future Me <letters@example.com>",
            ACCESS_TEAM_DOMAIN: "https://myteam.cloudflareaccess.com",
            ACCESS_AUD: "aud-tag-123",
            TIMEZONE: "UTC",
            DEV_BYPASS: "",
          },
        },
      }),
    ],
    test: {
      setupFiles: ["./test/apply-migrations.ts"],
    },
  };
});
