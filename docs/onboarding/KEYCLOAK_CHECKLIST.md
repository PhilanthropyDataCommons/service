# Keycloak Checklist

This is intended to be a comprehensive checklist of Keycloak configurations that
should be present to fully interoperate with the PDC service and external IdPs
as expected. It is intended to remind, not to detail setup of each item.

Jar files come from the "auth" project Releases here:
https://github.com/PhilanthropyDataCommons/auth/releases

- [ ] Required action `.jar` file in `providers` directory
- [ ] SMS 2FA `.jar` file in `providers` directory
- [ ] Theme `.jar` file in `providers` directory
- [ ] Link to Welcome Page `.jar` file in `providers` directory
- [ ] A realm matching the PDC service env vars (rest is part of this realm)
- [ ] Authn Required Actions includes "Update mobile number" enabled
- [ ] Authn Required Actions includes "Link to Welcome Page" enabled (and last)
- [ ] Client `pdc-link-to-welcome-page` links to a welcome page
- [ ] Authn "Link to Welcome Page" action uses `pdc-link-to-welcome-page` client
- [ ] Browser authn flow includes "TOTP or SMS" after passphrase
- [ ] SMS Authentication step in Browser authn flow has an alias
- [ ] SMS Authentication step also has SenderId "Philanthropy Data Commons"
- [ ] Localization Enabled.
  - [ ] Locales: `English` for both fields.
  - [ ] Realm overrides: "translation" for `maintenanceNotice` is set
- [ ] Custom Login theme `pdc-keycloak-theme` enabled (realm Themes)
- [ ] Custom Email theme `pdc-keycloak-theme` enabled (realm Themes)
- [ ] Use `pdc-` prefix on custom clients to distinguish from built-in clients
- [ ] `pdc-openapi-docs` client (service API docs use this)
- [ ] `pdc-admin` group for human PDC administrators (service and Keycloak)
- [ ] `pdc-admin` realm role for PDC service administrators
- [ ] `pdc-admin` realm role assigned to `pdc-admin` group
- [ ] The following (Client) roles assigned to the `pdc-admin` group:
  - [ ] `realm-management` `manage-users`
  - [ ] `realm-management` `view-users`
  - [ ] `realm-management` `query-users`
  - [ ] `realm-management` `query-groups`
  - [ ] `realm-management` `view-clients`
  - [ ] `realm-management` `create-client`
  - [ ] `realm-management` `manage-clients`
  - [ ] `realm-management` `query-clients`
  - [ ] `realm-management` `view-identity-providers`
  - [ ] `realm-management` `manage-identity-providers`
  - [ ] `realm-management` `view-realm`
  - [ ] `realm-management` `view-events`
  - [ ] `realm-management` `view-organizations`
  - [ ] `realm-management` `manage-organizations`
  - [ ] `realm-management` `query-organizations`
- [ ] At least one user assigned to `pdc-admin` group
- [ ] Organizations enabled
- [ ] Admin Permissions enabled in realm (aka Fine-grained Admin Permissions)
- [ ] Email as username enabled (realm Login, assists IdP domain-name matching)
- [ ] Login with email enabled (realm Login, assists IdP domain-name matching)
- [ ] Browser authn flow includes organization elements
- [ ] Broker first login authn flow includes organization elements
- [ ] `organizations` Client scope with `organizations` mapper (for JWT)
- [ ] Custom clients have `organizations` client scope assigned as default
  - [ ] Except Exchange clients, assign as optional until this bug is fixed:
        https://github.com/keycloak/keycloak/issues/50882
- [ ] Custom clients inherit realm Login theme (set to `Choose...`, no override)
- [ ] `kc-admin-api` built-in client scope assigned as optional to the
      clients that need Admin REST API access (the OpenAPI docs client,
      the admin front-end app if used, and the service account client
      used by the PDC syncs).
- [ ] Forgot password link enabled (realm Login)
- [ ] Reset credentials flow requires existing 2FA entry (does not reset 2FA)
