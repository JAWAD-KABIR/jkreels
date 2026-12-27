# Third-Party Notices & Licenses

JKReels' original source code, assets, and documentation are licensed under **All rights reserved** (see [LICENSE](./LICENSE)). All third-party software, libraries, fonts, and media references listed below remain under their respective licenses.

---

## External Tools (Not Bundled in This Repository)

Users download these tools separately into `bin/` (git-ignored) or make them available on system `PATH`.

| Tool | Official Source | License |
| :--- | :--- | :--- |
| **FFmpeg & FFprobe** | [ffmpeg.org](https://ffmpeg.org/download.html) | **LGPL v2.1+** by default; **GPL v2+** if compiled with `--enable-gpl` (e.g., builds including `libx264`). See [ffmpeg.org/legal.html](https://ffmpeg.org/legal.html). |
| **yt-dlp** | [github.com/yt-dlp/yt-dlp](https://github.com/yt-dlp/yt-dlp) | **The Unlicense** (public domain dedication). See the [yt-dlp LICENSE](https://github.com/yt-dlp/yt-dlp/blob/master/LICENSE). |

---

## Fonts

| Font | Location / Package | License |
| :--- | :--- | :--- |
| **Sora** (variable TTF) | `assets/fonts/variable/Sora-Variable.ttf` and `@fontsource/sora` (`5.3.0`) | **SIL Open Font License 1.1 (OFL-1.1)**. See [openfontlicense.org](https://openfontlicense.org/). |

Caption styling also allows selecting standard system fonts (`Arial`, `Impact`, `Georgia`, `Courier New`, `Trebuchet MS`, `Verdana`, `Comic Sans MS`), which are not bundled in this repository and rely on fonts installed on the user's system.

---

## Background Music Metadata (`assets/music/music.json`)

The 22 MP3 audio files referenced in `assets/music/music.json` are **not** included in this repository. Each entry lists its original artist, duration, Pixabay source URL, and license:

- **Source:** [Pixabay Music](https://pixabay.com/music/)
- **License:** **Pixabay Content License** (users download tracks directly from the links in `assets/music/music.json` into `assets/music/`). Under the Pixabay Content License, tracks must not be redistributed as standalone audio files.

---

## Direct npm Dependencies

Versions and licenses below were read directly from each installed package's `package.json`.

### Runtime Dependencies (`dependencies`)

| Package | Installed Version | License |
| :--- | :--- | :--- |
| `@electron-toolkit/preload` | `3.0.2` | MIT |
| `@electron-toolkit/utils` | `4.0.0` | MIT |
| `@fontsource/sora` | `5.3.0` | OFL-1.1 |
| `clsx` | `2.1.1` | MIT |
| `lucide-react` | `1.76.0` | ISC |
| `tailwind-merge` | `2.6.2` | MIT |

### Development & Build Dependencies (`devDependencies`)

| Package | Installed Version | License |
| :--- | :--- | :--- |
| `@types/node` | `22.20.5` | MIT |
| `@types/react` | `19.3.0` | MIT |
| `@types/react-dom` | `19.3.0` | MIT |
| `@vitejs/plugin-react` | `4.7.0` | MIT |
| `autoprefixer` | `10.7.0` | MIT |
| `electron` | `34.5.8` | MIT |
| `electron-builder` | `26.0.12` | MIT |
| `electron-vite` | `6.0.0` | MIT |
| `postcss` | `8.5.33` | MIT |
| `react` | `19.3.1` | MIT |
| `react-dom` | `19.3.1` | MIT |
| `tailwindcss` | `3.4.19` | MIT |
| `typescript` | `5.9.3` | Apache-2.0 |
| `vite` | `6.4.6` | MIT |

Transitive dependencies are locked in `package-lock.json` and carry their own licenses in their respective `node_modules/` packages.
