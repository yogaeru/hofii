import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import * as v from "valibot";

import { parseConfigTOML } from "#/core/config/parser";
import { ConfigSchema } from "#/core/config/schema";
import { buildDiffString, diffConfig } from "#/core/diff";
import {
  applyMimeApps,
  applyMimeAppsContent,
  DEFAULT_MIME_MAP,
  parseMimeDefaults,
  resolveDefaultsMimeApps,
} from "#/core/mimeapps";
import { setHofiEnv } from "#/data/env";
import { getMetadata, resetMetadata } from "#/data/metadata";

test("ConfigSchema validates defaults presets and nested mimeapps overrides", () => {
  const parsed = v.parse(ConfigSchema, {
    defaults: {
      browser: "firefox.desktop",
      video: ["mpv.desktop", "vlc.desktop"],
      mimeapps: {
        "text/html": "zen.desktop",
        "x-scheme-handler/magnet": "qbittorrent.desktop",
      },
    },
  });
  assert.equal(parsed.defaults?.browser, "firefox.desktop");
  assert.deepEqual(parsed.defaults?.video, ["mpv.desktop", "vlc.desktop"]);

  assert.throws(
    () => v.parse(ConfigSchema, { defaults: { brower: "firefox.desktop" } }),
    v.ValiError,
  );
  assert.throws(
    () =>
      v.parse(ConfigSchema, {
        defaults: { mimeapps: { "not-a-mime": "app.desktop" } },
      }),
    v.ValiError,
  );
  assert.throws(
    () => v.parse(ConfigSchema, { defaults: { image: [] } }),
    v.ValiError,
  );
  assert.throws(
    () => v.parse(ConfigSchema, { defaults: { pdf: "has space.desktop" } }),
    v.ValiError,
  );
});

test("resolveDefaultsMimeApps expands presets and merges mimeapps overrides on top", () => {
  const resolved = resolveDefaultsMimeApps({
    browser: "firefox.desktop",
    pdf: "evince.desktop",
    mimeapps: {
      "text/html": "zen.desktop",
      "x-scheme-handler/magnet": "qbittorrent.desktop",
    },
  });

  assert.equal(resolved["text/html"], "zen.desktop;");
  assert.equal(resolved["x-scheme-handler/http"], "firefox.desktop;");
  assert.equal(resolved["x-scheme-handler/https"], "firefox.desktop;");
  assert.equal(resolved["application/pdf"], "evince.desktop;");
  assert.equal(resolved["x-scheme-handler/magnet"], "qbittorrent.desktop;");
  for (const mime of DEFAULT_MIME_MAP.browser) {
    assert.ok(resolved[mime]);
  }
});

test("applyMimeAppsContent preserves other sections, comments, and unmanaged keys", () => {
  const input = `[Added Associations]
text/plain=org.gnome.TextEditor.desktop;

[Default Applications]
text/html=firefox.desktop;
# user comment
image/png=loupe.desktop;
video/mp4=mpv.desktop;

[Removed Associations]
text/html=chromium.desktop;
`;

  const updated = applyMimeAppsContent(
    input,
    { "text/html": "zen.desktop;", "application/pdf": "evince.desktop;" },
    ["video/mp4"],
  );

  assert.equal(
    updated,
    `[Added Associations]
text/plain=org.gnome.TextEditor.desktop;

[Default Applications]
text/html=zen.desktop;
# user comment
image/png=loupe.desktop;
application/pdf=evince.desktop;

[Removed Associations]
text/html=chromium.desktop;
`,
  );
});

test("applyMimeApps applies [defaults] + [defaults.mimeapps], backs up, updates state, and removes entries", async () => {
  const tmpHome = await fs.mkdtemp(path.join(os.tmpdir(), "hofii-mime-test-"));
  const prevHome = process.env.HOME;
  const prevXdg = process.env.XDG_CONFIG_HOME;
  process.env.HOME = tmpHome;
  delete process.env.XDG_CONFIG_HOME;
  resetMetadata();
  setHofiEnv("general", { backup: true });

  try {
    const configPath = path.join(tmpHome, "config.toml");
    await fs.writeFile(
      configPath,
      `
[defaults]
pdf = "evince.desktop"
image = ["loupe.desktop", "gimp.desktop"]

[defaults.mimeapps]
"application/pdf" = "zathura.desktop"
"x-scheme-handler/mailto" = "thunderbird.desktop"
`,
      "utf8",
    );

    const parsed = await parseConfigTOML(configPath);
    const mimePath = path.join(tmpHome, ".config", "mimeapps.list");
    await fs.mkdir(path.dirname(mimePath), { recursive: true });
    await fs.writeFile(
      mimePath,
      "[Default Applications]\ntext/plain=kate.desktop;\n",
      "utf8",
    );

    const diff1 = diffConfig(parsed);
    assert.equal(diff1.mimeapps.added["application/pdf"], "zathura.desktop;");
    assert.equal(
      diff1.mimeapps.added["image/png"],
      "loupe.desktop;gimp.desktop;",
    );
    assert.equal(
      diff1.mimeapps.added["x-scheme-handler/mailto"],
      "thunderbird.desktop;",
    );
    assert.match(
      buildDiffString(diff1),
      /\[ADDED\] application\/pdf -> zathura\.desktop;/,
    );

    const backupDir = path.join(tmpHome, "backups");
    const report1 = await applyMimeApps(diff1.mimeapps, {
      backupSessionDir: backupDir,
    });
    assert.equal(report1.skipped.length, 0);

    const live1 = parseMimeDefaults(await fs.readFile(mimePath, "utf8"));
    assert.equal(live1["text/plain"], "kate.desktop;");
    assert.equal(live1["application/pdf"], "zathura.desktop;");
    assert.equal(live1["image/png"], "loupe.desktop;gimp.desktop;");
    assert.equal(live1["x-scheme-handler/mailto"], "thunderbird.desktop;");
    assert.equal(
      await fs.readFile(
        path.join(backupDir, ".config", "mimeapps.list"),
        "utf8",
      ),
      "[Default Applications]\ntext/plain=kate.desktop;\n",
    );

    // Update pdf, remove image & mailto, keep unmanaged text/plain untouched
    const diff2 = diffConfig({ defaults: { pdf: "okular.desktop" } });
    assert.deepEqual(diff2.mimeapps.added, {
      "application/pdf": "okular.desktop;",
    });
    assert.ok(diff2.mimeapps.removed.includes("image/png"));
    assert.ok(diff2.mimeapps.removed.includes("x-scheme-handler/mailto"));

    await applyMimeApps(diff2.mimeapps, { backupSessionDir: backupDir });
    assert.deepEqual(parseMimeDefaults(await fs.readFile(mimePath, "utf8")), {
      "text/plain": "kate.desktop;",
      "application/pdf": "okular.desktop;",
    });
    assert.deepEqual(getMetadata().mimeapps, {
      "application/pdf": "okular.desktop;",
    });

    const diff3 = diffConfig({ defaults: { pdf: "okular.desktop" } });
    assert.deepEqual(diff3.mimeapps, { added: {}, removed: [] });
  } finally {
    process.env.HOME = prevHome;
    if (prevXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = prevXdg;
    await fs.rm(tmpHome, { recursive: true, force: true });
  }
});
