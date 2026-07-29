import { loadState, saveState, ensureConfig, isPrivacyOn } from "./lib/config.mjs";
import { t } from "./lib/i18n.mjs";

function usage(locale) {
  console.log(t(locale, "privacy.usage"));
}

function main() {
  const config = ensureConfig();
  const [, , cmd, minutesArg] = process.argv;
  const state = loadState();

  if (cmd === "on") {
    if (minutesArg) {
      const minutes = Number(minutesArg);
      if (!Number.isFinite(minutes) || minutes <= 0) {
        console.error(t(config.locale, "privacy.minutesPositive"));
        process.exit(1);
      }
      state.privacyManual = false;
      state.privacyUntil = new Date(Date.now() + minutes * 60 * 1000).toISOString();
    } else {
      state.privacyManual = true;
      state.privacyUntil = null;
    }
    saveState(state);
    console.log(
      JSON.stringify(
        {
          ok: true,
          privacy: true,
          until: state.privacyUntil,
          manual: state.privacyManual,
          locale: config.locale,
          note: t(config.locale, "privacy.note"),
        },
        null,
        2
      )
    );
    return;
  }

  if (cmd === "off") {
    state.privacyManual = false;
    state.privacyUntil = null;
    saveState(state);
    console.log(JSON.stringify({ ok: true, privacy: false }, null, 2));
    return;
  }

  if (cmd === "status" || !cmd) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          privacy: isPrivacyOn(state),
          privacyManual: state.privacyManual,
          privacyUntil: state.privacyUntil,
        },
        null,
        2
      )
    );
    return;
  }

  usage(config.locale);
  process.exit(1);
}

main();
