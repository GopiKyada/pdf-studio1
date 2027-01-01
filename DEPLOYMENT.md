# PDF Studio — Midnight Iris theme

This update adds a dark navy dashboard, purple-to-indigo buttons, cyan accents, and tool-specific highlight colors. The editor, document preview and tool forms remain light for readability. PDF processing, crop controls and all twelve tool routes are unchanged.

## 1. Update an existing GitHub repository (recommended)

1. In PowerShell or the VS Code terminal, clone your existing repository into a new folder:
   ```powershell
   git clone https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git
   cd YOUR-REPOSITORY
   git switch main
   git pull origin main
   ```
   If the repository uses a different default branch, use that branch instead.
2. Extract the supplied ZIP and copy all extracted files into the cloned folder, replacing files when prompted. **Do not delete the hidden .git folder.**
3. Open the cloned folder in VS Code. Run:
   ```powershell
   npm ci
   npm test
   npm run build
   npm run dev
   ```
   Open the URL Vite prints. Stop the server with Ctrl+C.
4. Review and push:
   ```powershell
   git status
   git add .
   git commit -m "Redesign PDF Studio with Midnight Iris theme"
   git push origin main
   ```
5. If the existing Netlify site is linked to this repository and branch, it should redeploy automatically. In Netlify, open the site's Deploys screen and wait for the new deployment to publish.

## 2. New GitHub repository (only if you do not already have one)

Create an empty repository in GitHub (without an initial README, license or .gitignore), extract the ZIP, open its folder in VS Code, and run:

```powershell
npm ci
npm test
npm run build
git init
git add .
git commit -m "Launch PDF Studio Midnight Iris"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPOSITORY.git
git push -u origin main
```

Replace the example URL with your actual repository URL. Authenticate when prompted. Never commit passwords or tokens.

## 3. First Netlify deployment

- Sign in at https://app.netlify.com/ and use the option to import a project from Git.
- Connect GitHub and select your repository and production branch (normally main).
- Settings: build command `npm run build`, publish directory `dist`, and Node 22. These are already set in the included netlify.toml.
- Deploy and open the generated Netlify URL after a successful build.
- Check the dashboard, Edit PDF and Smart Scan, including refreshing an individual tool URL.

For an existing Netlify site, do not create another site; select the original site's Deploys screen instead.

## Notes

Use Node.js 22 locally to match Netlify. The original netlify.toml includes a redirect for direct navigation to all tool routes. The ZIP does not include node_modules or dist; npm ci and npm run build generate those locally.
