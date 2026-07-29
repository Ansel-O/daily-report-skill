import { ensureConfig, ensureDailyTemplate } from "./lib/config.mjs";
import { requireLocale, t } from "./lib/i18n.mjs";

function main() {
  const value = process.argv[2];
  if (!value || value === "status") {
    const config = ensureConfig();
    console.log(
      JSON.stringify(
        {
          ok: true,
          locale: config.locale,
          note: t(config.locale, "locale.current", { locale: config.locale }),
        },
        null,
        2
      )
    );
    return;
  }

  const locale = requireLocale(value);
  const config = ensureConfig({ locale });
  const template = ensureDailyTemplate(config.locale);
  console.log(
    JSON.stringify(
      {
        ok: true,
        locale: config.locale,
        templateCreated: template.created,
        note: t(config.locale, "locale.changed", { locale: config.locale }),
      },
      null,
      2
    )
  );
}

try {
  main();
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: String(error?.message || error) }));
  process.exit(1);
}
