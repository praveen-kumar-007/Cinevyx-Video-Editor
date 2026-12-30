# Cinevyx web app on a VPS (Docker)

The web app is static files. On the VPS it runs as one small container, separate from
anything else on the server:

- Files: `/opt/cinevyx/site` (the contents of `apps/web/dist`), config `/opt/cinevyx/nginx.conf` (copy in this folder).
- Container: `cinevyx-web`, image `nginx:alpine`, 128 MB memory limit, public port 8500 (HTTPS).
- Certificate: Let's Encrypt certificate for the server's IP address (name `cinevyx-ip`, profile
  `shortlived`, valid about 6 days). The server's existing certbot container renews it; a cron job
  (`/etc/cron.d/cinevyx`) reloads `cinevyx-web` every 6 hours so it picks up the new files.

## Update the site

1. `pnpm build`
2. Zip the contents of `apps/web/dist` and copy the zip to the server.
3. Extract over `/opt/cinevyx/site`. No restart is needed.

## Check the live site

    CINEVYX_URL=https://<address>:8500 pnpm exec playwright test --project=live

It opens the site, checks HTTPS and cross-origin isolation, then imports, splits and exports a clip.
