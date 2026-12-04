# User and Org Data Synchronization

PDC keeps a cached replica of the realm's users, organizations, and
memberships so applications can tell which users still exist and can log
in, and which organizations exist, what they are named, and who belongs
to them, without calling Keycloak. A sync refreshes that cache:

1. `POST /users/sync` or `POST /organizations/sync` with an
   `Authorization` header whose JWT carries the realm-management roles
   Keycloak requires on the equivalent listings: `view-users` or
   `manage-users` for the user sync; `view-organizations`,
   `manage-organizations`, or `manage-realm`, plus `view-users` or
   `manage-users`, for the organization sync. The Admin REST API
   additionally requires tokens issued for a client holding the built-in
   `kc-admin-api` client scope. The response is a sync task with status
   `pending`.
2. Poll `GET /users/sync/{userSyncTaskId}` or
   `GET /organizations/sync/{organizationSyncTaskId}` until the status
   is `completed` or `failed`.

The sync lists the realm at the Keycloak Admin REST API using the
requester's own credentials and merges it into the `users`,
`organizations`, and `user_organization_memberships` tables. Rows
Keycloak reports as deleted, disabled, or removed get `disabledAt` set
instead of being deleted, keeping rows for referential integrity;
`disabledAt` clears once Keycloak reports the row live again (a user
login also clears it). The organization sync merges discovered members
into the `users` table, but only the user sync performs the realm-wide
disable sweep for users. The requester's `Authorization` header is
stored only inside the background-job payload, where it expires with
the token.

## Getting Users and Organizations

The `/users`, `/organizations`, and
`/organizations/{keycloakOrganizationId}` endpoints serve this cache.
`GET /users` always returns the caller's own record. Beyond that:

| Caller holds                                                                                                                                                               | Sees                                                                               |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| The PDC-service `pdc-admin` realm role                                                                                                                                     | Every organization; every cached user and member, including ones Keycloak disabled |
| An organization `realm-management` role (`view-organizations`, `manage-organizations`, or `manage-realm`) and a user role (`query-users`, `view-users`, or `manage-users`) | Every organization; every cached user and member, including ones Keycloak disabled |
| An organization `realm-management` role (`view-organizations`, `manage-organizations`, or `manage-realm`) alone                                                            | Every organization; no `members`                                                   |
| The organization in the JWT `organizations` claim                                                                                                                          | That organization; its `members` and its active cached users                       |
| `view` (or `manage`) on a linked changemaker, funder, or data provider                                                                                                     | That organization; its `members` and its active cached users                       |

A linked entity is one whose `keycloakOrganizationId` equals the
organization's Keycloak ID. Callers in the last two rows see neither
users that Keycloak disabled nor `formerMembers`; callers in the first
two rows see both. Every hidden list is empty rather than null. Seeing
an organization does not grant `view` on its linked entities. The last
row mirrors the `view` rows for changemaker, funder, and data provider
in the [Permissions](./PERMISSIONS.md) tables.
