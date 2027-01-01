# PDF Studio — React

A responsive, browser-based PDF workspace built with React 18, Vite, JavaScript,
PDF.js and pdf-lib. All document processing happens locally in your browser.
No API key, backend, database or subscription is needed.

## Run on your Windows PC (VS Code)

1. Install Node.js 22 LTS from https://nodejs.org/ if it is not installed.
2. Extract the ZIP, then open the extracted project folder in VS Code.
3. In Terminal > New Terminal, check that you are in the folder containing package.json.
4. Run:

```powershell
node --version
npm --version
npm install
npm run dev
```

Open the Local URL printed by Vite (normally http://localhost:5173).
Press Ctrl+C in the terminal to stop the dev server. Edit the files in src/ and
Vite will refresh the app automatically. If PowerShell blocks npm.ps1, use
the Command Prompt terminal in VS Code, or use npm.cmd instead of npm.

## What is included

- Import PDF, text selection, word/line replacement, add text, undo/redo, search,
  page navigation, zoom, and export.
- Original-font, size and color detection. If the original font cannot render a
  replacement character, the editor asks you for a matching TTF or OTF file
  rather than silently substituting another font.
- Image to PDF (JPG, PNG, WebP, BMP) with reordering, page size and margin.
- Merge two or more PDFs while retaining the original page content.
- Smart Scan: automatic document detection, four-corner perspective correction,
  rectangular crops, live corrected preview, per-page enhancements and PDF/image export.
- DOCX to PDF conversion, PDF to JPG at selectable DPI, and Split PDF.
- Import the result of PDF-producing tools back into the editor.

## Project structure

```text
PDF-Studio-React/
├── index.html
├── package.json
├── package-lock.json
├── vite.config.mjs
├── netlify.toml
├── src/
│   ├── main.jsx
│   ├── App.jsx
│   ├── components/
│   │   ├── Header.jsx
│   │   ├── EditorToolbar.jsx
│   │   ├── UtilityToolbar.jsx
│   │   ├── EditorWorkspace.jsx
│   │   └── ToolsDialog.jsx
│   ├── lib/
│   │   ├── editor-engine.mjs
│   │   ├── appearance.mjs
│   │   ├── pdfjs-engine.mjs
│   │   ├── pdf-tools.mjs
│   │   ├── extra-tools.mjs
│   │   ├── docx-to-pdf.mjs
│   │   └── zip-utils.mjs
│   └── styles/
│       ├── style.css
│       └── theme.css
├── public/
│   ├── fonts/
│   └── vendor/
└── tests/
```

- Change brand name, header, buttons and layout in src/components.
- Change accent colors, fonts and responsive layout in src/styles/theme.css.
- Change converter options and dialogs in ToolsDialog.jsx.
- Change PDF editing logic in lib/editor-engine.mjs. The editor canvas and its
  overlay are managed by this isolated engine, mounted through a React effect.
  React manages the surrounding UI and conversion dialog state. Keep editor DOM
  IDs consistent with the engine when changing markup.
- Keep public/vendor and its bundled resource directories in place. They contain
  PDF.js, its worker and fonts, PDF-lib, and license files. The UI's DM Sans font
  license is also included.

## Test and build

```powershell
npm test
npm run build
npm run preview
```

The production output is generated in dist/. Use npm install or npm ci to restore
dependencies; node_modules and dist are deliberately not included in the ZIP.

## Push to GitHub

Install Git for Windows from https://git-scm.com/download/win if necessary;
restart VS Code afterwards. Create an empty GitHub repository (without README)
and copy its HTTPS URL. In the project's terminal run:

```powershell
git --version
git init
git add .
git commit -m "Initial React PDF Studio"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/YOUR_REPOSITORY.git
git push -u origin main
```

If origin already exists, use git remote -v to check it and
git remote set-url origin https://github.com/YOUR_USERNAME/YOUR_REPOSITORY.git
to correct it if necessary. Complete the browser sign-in if Git Credential
Manager prompts you. Do not add credentials or tokens to source code.

For subsequent updates:

```powershell
git add .
git commit -m "Update PDF Studio"
git push
```

## Deploy to Netlify

Import the GitHub repository into Netlify. The included netlify.toml sets the
build command to npm run build, the publish directory to dist, and Node 22.
No environment variables are required. Deploy from the repository root.

## Limitations

PDFs are fixed-position documents, so exact text preservation is not possible
for every PDF. Subset fonts may lack glyphs; use the correct full font when
prompted. Some rotated text, complex backgrounds, scanned pages and unusual
font encodings cannot be directly edited. Edited pages are flattened into
high-resolution images on export; unedited pages retain original PDF content.
Longer replacement text does not automatically reflow surrounding text.

Smart Scan produces image-based PDFs and does not include OCR. Its automatic
crop uses luminance, color-contrast and outline heuristics; review the
selected corners or adjust them manually. Mobile camera availability is
device-dependent.
DOCX conversion supports common formatting, text, tables and inline pictures,
but is not an exact Microsoft Word layout engine and outputs raster pages.
It is a converter, not a full Word document editor.

## Verification

The dependency installation, Vite production build and two automated PDF
processing test suites passed. The production browser preview displayed the
sample PDF, applied a text correction, undid it, and opened/closed the React
Smart Scan dialog. Physical mobile camera and every conversion path were not
end-to-end retested in the React interface.

## Dashboard and individual pages

The dashboard is the home page, with twelve independent routes and a return
link on every tool page. The same routes work in Vite and Netlify:

| Route | Tool |
|---|---|
| / | All tools dashboard |
| /edit-pdf | Edit PDF |
| /image-to-pdf | Image to PDF |
| /merge-pdf | Merge PDFs |
| /smart-scan | Smart Scan |
| /word-to-pdf | Word to PDF |
| /pdf-to-jpg | PDF to JPG |
| /split-pdf | Split PDF |
| /rotate-pdf | Rotate PDF |
| /organize-pdf | Organize Pages |
| /watermark-pdf | Watermark PDF |
| /compress-pdf | Compress PDF |
| /extract-text | Extract Text |

Clean routes use browser history without reloading the editor. Older hash
bookmarks still work. The Netlify configuration includes a rewrite to index.html
so direct URLs and refreshes work after deployment. The mobile replacement
editor remains at the top with Apply and Cancel side by side. In-app navigation
retains editor state; refreshing the browser clears unsaved edits.

## Install this complete ZIP

This archive is flat: package.json is directly in the extracted folder.
In VS Code, open this folder, not an outer parent. Run npm install and npm run dev.
No extra routing dependency is needed.

## Safely update the existing GitHub repository

If your push was rejected because of remote changes, use a fresh clone instead
of initializing a new disconnected repository.

1. In PowerShell, run:
   cd "$HOME\Downloads"
   git clone https://github.com/GopiKyada/pdf-studio.git pdf-studio-live
   cd pdf-studio-live
2. Extract this ZIP in a separate directory. Copy all of its contents into
   the cloned repository root. Back up or merge your own custom edits.
   Keep the clone's hidden .git folder. Do not copy an outer container folder.
3. In VS Code open the cloned folder. Confirm package.json is at its root.
4. Run npm install, npm test, npm run build, and npm run dev for local testing.
5. Stop the dev server with Ctrl+C. Then run:
   git status
   git add .
   git commit -m "Update PDF Studio dashboard and dedicated tool pages"
   git push origin main
6. In Netlify make sure Base directory is blank, Build command is npm run build,
   and Publish directory is dist. The repository is already connected, so you do
   not need to create a new Netlify site.

If the old GitHub repository has a nested PDF-Studio-React folder, the updated
root project is now authoritative. Keep the old folder until you have verified
any unique files; do not delete it blindly. Netlify must build from the root.

Verification: npm ci, npm test (including route tests), and npm run build passed.
All seven cards were opened in the local browser preview; the editor sample edit
survived dashboard navigation; a Word to PDF page reload succeeded. Physical
mobile devices and all conversion workflows were not retested end to end.
No GitHub push or Netlify deployment was performed on your behalf.


## New tools in this expanded version

- Rotate PDF: 90°, 180° or 270° for selected pages, preserving page content.
- Organize Pages: specify the desired order, e.g. 3,1,5-7; omit unwanted pages.
- Watermark: custom Latin-script text, size, opacity and angle.
- Compress: rasterizes each page at selectable DPI and JPEG quality. It is
  intended mainly for image-based PDFs; text selection, links, forms and editable
  layers are lost. If the output is not smaller, no replacement is downloaded.
- Extract Text: downloads selectable text from specified pages as UTF-8 TXT.
  OCR is not included and complex reading orders may differ from the original.

All five are accessible from the dashboard. Their logic is in
src/lib/new-tools.mjs and their options are in src/components/ToolsDialog.jsx.
The existing editor was not changed. For documents with digital signatures,
creating a modified PDF may invalidate the signatures.

Expanded-version verification: four automated test suites and production build
passed; the local browser opened each of the five new tool pages from its
dashboard card. Rotation, reordering, watermark and text extraction are covered
by automated tests. Compression and physical mobile devices were not tested
end-to-end. No GitHub or Netlify changes were made.


## Smart Scan — advanced crop system

Open **Smart Scan** at `/smart-scan`. All previous PDF Studio tools remain
available from the dashboard.

1. Import one or more photos using the file picker, drag-and-drop, or the device
   camera. Select a photo using the page list or Previous/Next.
2. Auto-crop is on by default. Smart Scan evaluates light and dark paper,
   color contrast and document outlines. Use **Detect all unadjusted pages**
   to review the batch; existing custom crops are preserved. If the detector
   cannot reliably find a boundary, the photo is kept intact.
3. Drag all four corners for perspective correction, drag the edge handles
   for precise trimming, or drag inside the selection to move it. Switch to
   Rectangle for straight-sided cropping. A4, Letter, Square and ID-card
   presets initialize a crop shape (manual adjustment is then free).
   Grid, 100–300% zoom, drag magnifier, undo and redo support precision.
   Focus a handle and use arrow keys (Shift for larger movement).
4. The side-by-side live preview displays the flattened scan, including
   rotation, filter, shadow normalization and fine adjustments.
5. Each photo has independent crop and enhancement settings. Rotate left/right,
   fine-straighten up to 15°, trim extra edges, adjust brightness, contrast
   and sharpness, or choose a filter: Auto Enhance, Clean Document, Original
   Color, Grayscale, Black & White or Adaptive B&W. Use Apply enhancements to
   all to copy only enhancements, not crop boundaries.
6. Set PDF page size, margin, image resolution (1600/2400/4096 px maximum long
   edge), and PNG lossless or JPEG encoding. **Download selected scan** exports
   the image by itself. Convert & download combines the pages in list order
   as a PDF. Import result opens the PDF editor.

Photos remain on the device. Original files are not modified. No API keys,
additional packages, server or account are required. Detection uses
deterministic image-processing heuristics rather than OCR or a cloud model;
low-contrast surfaces, busy backgrounds, curved pages, heavy shadows or
occluded corners may need manual adjustment. The live preview uses a
downsampled image, so exact pixel results may differ at full export
resolution. Export is capped at approximately 12 megapixels and the
selected long-edge maximum, for memory safety. Fine rotation adds white
space rather than clipping the scan. There is no searchable OCR layer.
Mobile camera availability depends on the browser/device.

### Advanced crop verification

The five existing Node test suites (extended with dark paper, color contrast,
small card, crop geometry, shadow normalization and rotation/resolution
bounds) and the Vite production build passed. Separately, a local Canvas
integration test decoded light and dark synthetic photo files, detected
their edges, exported cropped PNG/JPEG scans and generated a two-page PDF
with independent per-page settings and verified page order and size.
The environment did not provide a working Chromium executable, so live
pointer/touch interaction and physical camera capture were not tested in
this update. Netlify and GitHub deployment were not performed.

### Run locally

```bash
npm install
npm run dev
```

For Netlify deploy the project directory using build command
`npm run build` and publish directory `dist` (already set in
`netlify.toml`). No environment variables required.
