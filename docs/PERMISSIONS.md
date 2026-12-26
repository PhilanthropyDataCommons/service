# Permissions

The Philanthropy Data Commons (PDC) uses [Keycloak] to manage users and groups.
Within the PDC service (not PDC Keycloak), permissions can be granted on data to
particular users and groups by reference to their respective Keycloak UUIDs.

Keycloak implements open standards for authentication and authorization such as
[OpenID Connect] which in turn uses a variety of other open standards. Much of
the terminology in this document comes from such standards or Keycloak and is
beyond the scope of this document. The focus of this document is to provide an
overview of data permissions within the PDC and how to grant or revoke such
permissions.

[Keycloak]: https://www.keycloak.org/documentation
[OpenID Connect]: https://openid.net/developers/how-connect-works/

## Example Workflow

This is a high level overview of a workflow whereby a changemaker gains the
ability to grant permissions on its data to other parties. Background details
and how to perform most of these steps follow in this document.

1. Funder bulk uploads changemakers and corresponding changemaker proposals.
2. One of the above changemakers requests access to the PDC.
3. PDC admin adds Keycloak organization for changemaker.
4. PDC admin [integrates the changemaker's IdP] or adds/updates users directly.
5. PDC admin links the new Keycloak organization to PDC service using its UUID.
6. PDC admin grants `manage` permission to changemaker using PDC service.
7. Changemaker may grant additional permissions using PDC service.

See also a [checklist to onboard organizations].

[integrates the changemaker's IdP]: ./onboarding/ORGANIZATION_IDP_INTEGRATION.md
[checklist to onboard organizations]: ./onboarding/ORGANIZATION_ONBOARDING_CHECKLIST.md

## Users and Their Keycloak UUIDs

Users log in to PDC via a PDC Keycloak instance styled in the PDC UI theme. A
user in Keycloak has a unique identifier, a UUID, associated. After login, the
user has a Bearer JSON Web Token (JWT) that when sent as part of the
Authorization header to the service allows the PDC to authenticate the user.
Part of this JWT is the "subject" or `sub` field with the value being the UUID.

For example, here is the relevant portion of a decoded JWT:

```json
  "sub": "8f6e6dd9-d4af-45db-af50-712f7e962cd7",
```

Users can find their IDs by logging in, making a request via the API docs page,
and finding then decoding the JWT (the word `Bearer` precedes the JWT).

Administrators of the PDC Keycloak realm can find any user's ID by logging into
the admin interface, visiting the PDC realm, selecting "Users", and selecting a
user. The UUID is shown both in the URL and in the ID field of the user page.

Within the PDC service, we usually refer to this UUID as the [`keycloakUserId`].

[`keycloakUserId`]: https://github.com/PhilanthropyDataCommons/service/blob/main/src/types/User.ts#L7

## User and Org Data Synchronization

The PDC service keeps a cache of user existence and identity in its
`/users` endpoints and organization existence, names, and memberships in
its `/organizations` endpoints. See
[User and Org Data Synchronization](./USER_AND_ORG_DATA_SYNCHRONIZATION.md)
for how the caches are synchronized from Keycloak, including the
realm-management roles each sync requires.

## Groups and Their Keycloak UUIDs

Groups of PDC users are managed within Keycloak via the [Keycloak organizations]
capability. Like Keycloak users, Keycloak organizations are identified by UUID.
Assuming the (OAuth) Client used to log in requests the `organizations` scope,
group membership is shown within a user's JWT in the `organizations` section.
For the PDC UI and OpenAPI documentation that scope is configured by default.

For example, here is the relevant portion of a decoded JWT:

```json
  "organizations": {
    "ots": {
      "id": "04bef3db-421e-4611-a3da-75e7a270c3d5"
    }
  },
```

Permissions granted to a group apply only to requests whose JWT lists that
group. A user who belongs to several organizations but presents a JWT listing
only one of them receives that organization's group permissions and no others.
Likewise, permissions granted to all funders apply only to requests whose JWT
lists a group associated with a funder.
In the same way, a request counts as a member only of the groups its JWT lists,
both when viewing organizations and when linking an organization to a
changemaker.
Permissions granted directly to the user, or to all authenticated users, apply
whichever organizations the JWT lists.

Users can see their Keycloak organizations by decoding their JWTs (again,
assuming the client they used to log in requests the `organizations` scope), or
by logging into the account management interface e.g. URL `realms/pdc/account`.

Administrators of the PDC Keycloak realm can see organizations, respective
organization UUIDs, and organization members by logging into the Keycloak admin
interface, visiting the PDC realm, selecting "Organizations", and selecting an
organization. The organization UUID appears in the URL.

[Keycloak organizations]: https://www.keycloak.org/docs/26.1.0/server_admin/index.html#_managing_organizations

## How to Link Keycloak Organizations to PDC Service Entities

After [creating an organization in Keycloak], the organization can be linked to
a changemaker, funder, or data provider in the PDC service. There may be many
changemakers in the PDC that need no corresponding Keycloak organization. There
may be changemakers posted to the PDC service prior to creation of a Keycloak
organization as well.

To link an organization to its corresponding changemaker, funder, or data
provider in the PDC service, set the `keycloakOrganizationId` field of the PDC
entity using its respective API call URL.

For example, to link PDC service changemaker with service ID `42` to its PDC
Keycloak organization with Keycloak UUID `06e80ea0-32b7-4716-b031-95d701a88a2`,
call `PATCH /changemakers/42` with a JSON body such as

```json
{
	"keycloakOrganizationId": "06e80ea0-32b7-4716-b031-95d701a88a2"
}
```

As of this writing, the link of a Keycloak organization to a PDC service entity
such as a changemaker is not programmatically used yet. It is anticipated that a
future user interface would benefit from this association. For example, in order
for changemaker C to grant permissions to funder F, it becomes straightforward
and less error-prone for the interface to allow selection of funder F (to look
up the Keycloak organization UUID) rather than the changemaker either needing
access to the Keycloak organization list or having to phone a friend to get it.
The link also serves as a kind of documentation for who has granted access to
whom. This can be useful in troubleshooting which UUIDs are specified within
permissions. A system design goal to note is keeping Keycloak focused on its
area of specialization, namely users and groups, while letting the PDC service
manage data and permissions with reference to Keycloak. To put it another way,
Keycloak can be unaware of the PDC service data while the PDC service can be
aware of Keycloak users and groups. This is further reason to link Keycloak
organizations and changemakers in the PDC service while leaving the association
out of Keycloak.

[creating an organization in Keycloak]: https://www.keycloak.org/docs/26.1.0/server_admin/index.html#creating-an-organization

## Permission System Overview

The PDC permission system uses four concepts:

- **Grantee**: Who receives the permission (see Grantee Types below)
- **Context**: The entity the permission is granted against (e.g., "changemaker
  foo" or "funder bar")
- **Verb**: The action being permitted (see Available Verbs below)
- **Scope**: The type of data the permission enables access to (e.g.,
  `proposal`, `changemaker`)

### Grantee Types

A grant's `granteeType` says who receives the permission:

| Grantee type       | Who receives the permission                                                   |
| ------------------ | ----------------------------------------------------------------------------- |
| user               | The user identified by `granteeUserKeycloakUserId`                            |
| userGroup          | Members of the user group identified by `granteeKeycloakOrganizationId`       |
| allFunders         | Members of any user group associated with a funder's `keycloakOrganizationId` |
| authenticatedUsers | Every authenticated user                                                      |

### Available Verbs

The permission system supports the following verbs:

| Verb      | Description                                         |
| --------- | --------------------------------------------------- |
| view      | Read access to data                                 |
| create    | Create new data                                     |
| edit      | Modify existing data                                |
| delete    | Delete data                                         |
| manage    | Full permissions, including permission management   |
| reference | Use an entity as a pointer in data you are creating |

Note: The current implementation uses `edit` for both creation and modification
operations in most contexts. This is a known semantic mismatch with the intended
meaning of the verb.

A `manage` grant is treated as satisfying any verb check on the same scope.
A grant of `manage | proposal` on a funder context, for example, lets the
grantee view, create, edit, delete, and reference proposals for that funder
without naming each verb separately. `manage` does not expand the scope set;
a grantee holding `manage | proposal` does not gain access to `funder`-,
`opportunity`-, or `source`-scoped data unless those scopes are also
included in the grant.

The `any` scope is treated as satisfying any scope check on the same context.
A grant of `view | any` on a funder context, for example, lets the grantee
view funder-, opportunity-, proposal-, and proposal-field-value-scoped data
for that funder without naming each scope separately. The `any` scope is
useful for "owner" or "admin"-style grants that should automatically extend
to scope types added in the future. Combining `any` with `manage` (e.g.,
`manage | any`) effectively grants full administrative access on the given
context.

The `reference` verb is separate from `view` and `create` so that permission to
see an entity does not automatically imply permission to cite it from elsewhere,
and permission to create entities in one context does not automatically imply
permission to tag that creation with arbitrary related entities.

For example, "User X can view proposals of changemaker foo" breaks down as:

- Grantee: User X
- Verb: view
- Context: changemaker foo
- Scope: proposal

Currently, most enforced permissions use a scope that matches the context type
(e.g., funder context with funder scope). The data model supports more granular
grants where scope differs from context (e.g., opportunity context with proposal
scope), though not all combinations are currently enforced.

### Administrator Bypass

Users with the `pdc-admin` role in Keycloak automatically pass all permission
checks. This role grants full administrative access to the PDC service.

### Base Permissions

Some data is readable without any permission grant. These universal grants are
enforced by the router and the query layer, before the permission system is
consulted, so no `contextEntityType`, verb, or scope is involved.

| Entity                      | Public attributes readable by      | Endpoints                                                                                                                                                   |
| --------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| changemaker                 | everyone, unauthenticated included | `GET /changemakers`, `GET /changemakers/{changemakerId}`                                                                                                    |
| funder                      | any authenticated user             | `GET /funders`, `GET /funders/{funderShortCode}`                                                                                                            |
| funder collaborative member | any authenticated user             | `GET /funders/{funderShortCode}/members`, `GET /funders/{funderShortCode}/members/{memberFunderShortCode}`, `GET /funders/{funderShortCode}/collaboratives` |
| data provider               | any authenticated user             | `GET /dataProviders`, `GET /dataProviders/{dataProviderShortCode}`                                                                                          |
| base field                  | everyone, unauthenticated included | `GET /baseFields`                                                                                                                                           |

### Resolved Permissions on Entity Responses

Changemaker and funder responses include a readonly `permissions` attribute
describing the authenticated caller's _resolved_ permissions on that entity as
a map of scope to verbs, for example:

```json
{
	"permissions": {
		"changemaker": ["view", "edit"],
		"proposal": ["view"]
	}
}
```

Resolution applies the same semantics as enforcement:

- A granted `manage` verb expands to every verb at the granted scopes.
- A granted `any` scope expands to every native scope of the context type
  (changemaker: `changemaker`, `changemakerFieldValue`, `initiative`,
  `initiativeFieldValue`, `proposal`, `proposalFieldValue`, `source`;
  funder: `funder`, `opportunity`,
  `applicationForm`, `proposal`, `proposalFieldValue`, `source`,
  `terminologySet`). The literal `any` scope is never emitted.
- Grants held via user group membership, grants to all funders, and grants to
  all authenticated users are included.
- Administrators resolve to every verb at every native scope.

Changemakers and funders are permission leaves, so only grants made directly
on the entity contribute (there is no inheritance from other entities). A
scope named in a grant's `conditions` is excluded from that grant's
contribution, since the flat verb map cannot express a conditioned
permission — the map may understate but never overstates.

The map is empty (`{}`) for anonymous requests and for funders embedded
within another entity's response (e.g. the `funder` attached to a source or
opportunity); shallow changemaker embeds (e.g. `fiscalSponsors` entries) omit
the attribute entirely.

### Permission Grant Management

CRUD operations on permission grants require either the `pdc-admin` role or the
`manage` verb on the grant's context entity. Administrators may act on any
grant. Non-administrators holding `manage` on a given context entity may list,
read, create, update, and delete grants whose `contextEntityType` and
corresponding key identify that entity. `GET /permissionGrants` filters results
for non-administrators so they see only grants whose context entity they can
manage. `PUT /permissionGrants/:id` additionally requires `manage` on the
proposed context entity when the caller re-points a grant at a different
entity.

### Default Permission Grants

A `defaultPermissionGrant` grants no access itself and is never consulted when
checking permissions. It describes a permission grant to make against each
entity of a given type as that entity is created. It carries everything a permission
grant carries except the key naming a specific context entity, so a default permission
grant plus a newly created entity of its `contextEntityType` describes a permission
grant.

Whenever an entity is created, every default permission grant registered for
that entity's type generates a new matching permission grant against the new
entity, alongside the `manage` grant its creator always receives. The grants are made
in the same transaction as the entity, so an entity either exists with its
default grants or does not exist at all. Editing or deleting a default
permission grant leaves the grants it has already produced untouched.

For example, suppose an administrator works through these steps:

1. Funder A is created.
2. A default permission grant is created giving user X `view | funder` on
   funders.
3. Funder B is created. User X now holds a `view | funder` grant on funder B.
4. The default permission grant is deleted.

Afterward, user X still holds `view | funder` on funder B, because that grant
was made in step 3 and is independent of the default that produced it. User X
has no grant on funder A, because funder A existed before the default did.
Revoking user X's access to funder B means deleting that grant directly, like
any other permission grant.

CRUD operations on default permission grants, at `/defaultPermissionGrants`,
require the `pdc-admin` role. Default permission grants sit outside the
permission system rather than within it: holding `manage` on an entity does
not confer any access to them.

## Implemented Permissions

The following sections describe permissions that are actually enforced by the
PDC service. While the data model supports additional context+verb+scope
combinations, only those listed below affect access control.

### Funder Permissions

Permissions granted against a funder (using the funder's `shortCode` as the
context key).

| Verb   | Scope              | What It Enables                                                                                                                      |
| ------ | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| view   | funder             | View the funder in full, including its non-public attributes, its linked organization, and that organization's active cached members |
| view   | opportunity        | View the funder's opportunities                                                                                                      |
|        |                    | View bulk upload tasks associated with the funder's opportunities                                                                    |
| view   | applicationForm    | View application forms (and their fields) for the funder's opportunities                                                             |
| view   | proposal           | View proposals associated with the funder's opportunities                                                                            |
|        |                    | View proposal versions associated with the funder's opportunities                                                                    |
|        |                    | View changemaker-proposal associations for the funder's proposals                                                                    |
| view   | proposalFieldValue | View proposal field values for the funder's proposals                                                                                |
| create | opportunity        | Create opportunities for the funder                                                                                                  |
| delete | opportunity        | Delete the funder's opportunities that have no application forms or proposals                                                        |
| create | proposal           | Create proposals for the funder's opportunities                                                                                      |
|        |                    | Create bulk upload tasks for the funder's opportunities                                                                              |
| edit   | applicationForm    | Create application forms for the funder's opportunities, and update their fields                                                     |
| delete | applicationForm    | Delete application forms (and their fields) for the funder's opportunities, when no proposal version or bulk upload task uses them   |
| edit   | funder             | Create changemaker-proposal associations                                                                                             |
| edit   | proposal           | Create proposal versions for the funder's proposals                                                                                  |
| view   | source             | View the funder's sources                                                                                                            |
| create | source             | Create sources associated with the funder                                                                                            |
| edit   | source             | Update the funder's sources                                                                                                          |
| view   | terminologySet     | View the funder's terminology sets                                                                                                   |
| edit   | terminologySet     | Create or update terminology sets owned by the funder                                                                                |
| manage | funder             | View, send, and respond to funder collaborative invitations                                                                          |

### Changemaker Permissions

Permissions granted against a changemaker (using the changemaker's `id` as the
context key).

| Verb   | Scope                 | What It Enables                                                                                                                           |
| ------ | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| view   | changemaker           | View the changemaker in full, including its non-public attributes, its linked organization, and that organization's active cached members |
| view   | changemakerFieldValue | View the changemaker's field values                                                                                                       |
| create | changemakerFieldValue | Create field values for the changemaker                                                                                                   |
| view   | proposal              | View proposals associated with the changemaker                                                                                            |
|        |                       | View proposal versions associated with the changemaker                                                                                    |
|        |                       | View changemaker-proposal associations for the changemaker                                                                                |
| view   | proposalFieldValue    | View proposal field values for the changemaker's proposals                                                                                |
| edit   | proposal              | Create proposal versions for the changemaker's proposals                                                                                  |
| view   | source                | View the changemaker's sources                                                                                                            |
| create | source                | Create sources associated with the changemaker                                                                                            |
| edit   | source                | Update the changemaker's sources                                                                                                          |
| view   | initiative            | View the changemaker's initiatives                                                                                                        |
| edit   | initiative            | Create or update initiatives owned by the changemaker                                                                                     |
| delete | initiative            | Delete the changemaker's initiatives that have no field values                                                                            |
| view   | initiativeFieldValue  | View field values of the changemaker's initiatives                                                                                        |
| create | initiativeFieldValue  | Create field values for the changemaker's initiatives                                                                                     |
| edit   | initiativeFieldValue  | Update field values of the changemaker's initiatives                                                                                      |

### Opportunity Permissions

Permissions granted against an opportunity (using the opportunity's `id` as the
context key). Opportunity permissions inherit from the parent funder, so a
`create | proposal` grant on a funder automatically applies to all of that
funder's opportunities. Opportunity-level grants provide more granular control
for specific opportunities.

| Verb   | Scope              | What It Enables                                                                                                         |
| ------ | ------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| view   | opportunity        | View the specific opportunity                                                                                           |
| view   | applicationForm    | View application forms (and their fields) for the opportunity                                                           |
| view   | proposal           | View proposals associated with the opportunity                                                                          |
|        |                    | View proposal versions for the opportunity's proposals                                                                  |
|        |                    | View changemaker-proposal associations for the opportunity's proposals                                                  |
| view   | proposalFieldValue | View proposal field values for the opportunity's proposals                                                              |
| create | proposal           | Create proposals for the specific opportunity                                                                           |
|        |                    | Create bulk upload tasks for the specific opportunity                                                                   |
| edit   | applicationForm    | Create application forms for the opportunity, and update their fields                                                   |
| delete | opportunity        | Delete the opportunity, when it has no application forms or proposals                                                   |
| delete | applicationForm    | Delete application forms (and their fields) for the opportunity, when no proposal version or bulk upload task uses them |
| edit   | proposal           | Create proposal versions for the opportunity's proposals                                                                |

### Application Form Permissions

Permissions granted against an application form (using the application form's
`id` as the context key). Application form permissions inherit from the parent
opportunity (and from the opportunity's funder), so an `edit | applicationForm`
grant on an opportunity automatically applies to all of that opportunity's
application forms. Application-form-level grants provide more granular control
for specific forms. Application form fields share the permission of their
parent form — viewing or editing a field is gated by the form's permission,
not by a separate field-level permission.

| Verb   | Scope           | What It Enables                                                                                          |
| ------ | --------------- | -------------------------------------------------------------------------------------------------------- |
| view   | applicationForm | View the specific application form and its fields                                                        |
| edit   | applicationForm | Update the form's fields' labels, instructions, and input types (via `PATCH /applicationFormFields/:id`) |
| delete | applicationForm | Delete the form and its fields, when no proposal version or bulk upload task uses it                     |

### TerminologySet Permissions

Permissions granted against a terminology set (using the terminology set's `id`
as the context key). Terminology sets are funder-scoped: an `edit |
terminologySet` grant on a funder automatically applies to all of that funder's
terminology sets. Opportunity-level grants do **not** confer access to
terminology sets — terminology sets inherit only from the parent funder.

Because opportunity responses embed the bound terminology set, the inlined
`terminologySet` is only populated when the caller has `view | terminologySet`
(directly or via the funder cascade). Callers without that permission still see
the opportunity's `terminologySetId`, but the inlined `terminologySet` is
`null`. This keeps the embed consistent with the rule above: viewing an
opportunity does not, by itself, grant access to its terminology set's details.

| Verb      | Scope          | What It Enables                                                                              |
| --------- | -------------- | -------------------------------------------------------------------------------------------- |
| view      | terminologySet | View the specific terminology set                                                            |
| edit      | terminologySet | Update the terminology set's name and label fields                                           |
| reference | terminologySet | Bind the terminology set to an opportunity (via `terminologySetId` on `POST /opportunities`) |
| manage    | terminologySet | Full permissions including managing permission grants on the terminology set                 |

### Initiative Permissions

Permissions granted against an initiative (using the initiative's `id` as the
context key). Initiatives are changemaker-scoped: an `edit | initiative` grant
on a changemaker automatically applies to all of that changemaker's
initiatives. Initiative-level grants provide more granular control for specific
initiatives.

An `edit | initiative` grant is only actionable alongside `view | initiative`
(or a `manage` grant, which satisfies both). Endpoints that modify an
initiative resolve the initiative before checking the edit permission, so a
caller who cannot view an initiative receives a 404 rather than a 403.

| Verb   | Scope                | What It Enables                                                         |
| ------ | -------------------- | ----------------------------------------------------------------------- |
| view   | initiative           | View the specific initiative                                            |
| edit   | initiative           | Update the initiative's title                                           |
| delete | initiative           | Delete the initiative, when it has no field values                      |
| manage | initiative           | Full permissions including managing permission grants on the initiative |
| view   | initiativeFieldValue | View the initiative's field values                                      |
| create | initiativeFieldValue | Create field values for the initiative                                  |
| edit   | initiativeFieldValue | Update the initiative's field values                                    |

### InitiativeFieldValue Permissions

Permissions granted against an initiative field value (using the field value's
`id` as the context key). Initiative field values inherit from their initiative,
which in turn inherits from the initiative's changemaker, so a
`view | initiativeFieldValue` grant on a changemaker applies to the field values
of every initiative that changemaker leads. Field-value-level grants provide
more granular control for specific values.

The creator of an initiative field value receives a `manage | any` grant on it.

| Verb   | Scope                | What It Enables                                                          |
| ------ | -------------------- | ------------------------------------------------------------------------ |
| view   | initiativeFieldValue | View the specific initiative field value                                 |
| edit   | initiativeFieldValue | Update the field value's value, source, and `goodAsOf`                   |
| manage | initiativeFieldValue | Full permissions including managing permission grants on the field value |

Base field sensitivity is applied ahead of these grants: values of `public` base
fields are visible to any authenticated user, and values of `forbidden` base
fields are never returned, regardless of grants. Creating an initiative field
value also requires `reference | source` on the cited source, and so does
re-pointing an existing value at a new source.

Grants scoped to `initiativeFieldValue` accept a `baseFieldCategory` condition,
described under [Conditional Permissions](#conditional-permissions). The
condition narrows the grant wherever it is held, including when it is inherited
from the initiative or the changemaker. On `create` the condition is matched
against the category of the base field being written, so a conditioned grant
cannot be used to create values outside its categories.

### Proposal Permissions

Permissions granted directly against a proposal (using the proposal's `id` as
the context key). This provides the most granular access control for individual
proposals.

| Verb | Scope              | What It Enables                                         |
| ---- | ------------------ | ------------------------------------------------------- |
| view | proposal           | View the specific proposal                              |
|      |                    | View proposal versions for the proposal                 |
|      |                    | View changemaker-proposal associations for the proposal |
| view | proposalFieldValue | View proposal field values for the proposal             |
| edit | proposal           | Create proposal versions for the proposal               |

### ProposalFieldValue Permissions

Permissions to view proposal field values can be granted in two ways:

1. **Direct grants**: A `view | proposalFieldValue` permission can be granted
   directly on a proposal field value (using the field value's `id` as the
   context key). This provides the most granular control.

2. **Inherited grants**: The `proposalFieldValue` scope can be included in
   permissions granted at the proposal, opportunity, funder, or changemaker
   level. Users with such permissions can view field values for any proposals
   covered by that grant.

| Context     | Scope              | What It Enables                                        |
| ----------- | ------------------ | ------------------------------------------------------ |
| funder      | proposalFieldValue | View field values for all proposals under the funder   |
| changemaker | proposalFieldValue | View field values for all proposals of the changemaker |
| opportunity | proposalFieldValue | View field values for proposals in the opportunity     |
| proposal    | proposalFieldValue | View field values for the specific proposal            |

Note: Users who only have `view | proposal` scope (without `proposalFieldValue`)
can still view proposals but will see empty `fieldValues` arrays.

### ChangemakerFieldValue Permissions

Permissions to view changemaker field values can be granted in two ways:

1. **Direct grants**: A `view | changemakerFieldValue` permission can be granted
   directly on a changemaker field value (using the field value's `id` as the
   context key). This provides the most granular control.

2. **Inherited grants**: The `changemakerFieldValue` scope can be included in a
   permission granted at the changemaker level. Users with such a permission can
   view every field value of that changemaker.

| Context               | Verb   | Scope                 | What It Enables                           |
| --------------------- | ------ | --------------------- | ----------------------------------------- |
| changemaker           | view   | changemakerFieldValue | View all field values of the changemaker  |
| changemaker           | create | changemakerFieldValue | Create field values for the changemaker   |
| changemakerFieldValue | view   | changemakerFieldValue | View the specific changemaker field value |

### Data Provider Permissions

Permissions granted against a data provider (using the data provider's
`shortCode` as the context key).

| Verb   | Scope        | What It Enables                                                                                                                             |
| ------ | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| view   | dataProvider | View the data provider in full, including its non-public attributes, its linked organization, and that organization's active cached members |
| view   | source       | View the data provider's sources                                                                                                            |
| create | source       | Create sources associated with the data provider                                                                                            |
| edit   | source       | Update the data provider's sources                                                                                                          |

### Source Permissions

Permissions granted directly against a source (using the source's `id` as the
context key). Source permissions inherit from the source's parent entity, so a
`view | source`, `edit | source`, or `reference | source` grant on the source's
funder, changemaker, or data provider automatically applies to all of that
parent's sources. Source-level grants provide more granular control for specific
sources.

| Verb      | Scope  | What It Enables                                                                    |
| --------- | ------ | ---------------------------------------------------------------------------------- |
| view      | source | View the specific source                                                           |
| edit      | source | Update the source's label                                                          |
| reference | source | Cite the source when creating proposal versions, bulk upload tasks, or CFV batches |

The `reference | source` check is applied when a source is provided as an
attribute of data being created — currently when posting to
`/proposalVersions`, `/tasks/bulkUploads`, `/changemakerFieldValueBatches`, or
`/initiatives/:initiativeId/fieldValues`, and when a `PATCH` moves an initiative
field value to a different source.

### Conditional Permissions

Permission grants can optionally include `conditions` that restrict which
entities the grant applies to based on entity data. When a grant has conditions,
it only applies to entities that match the specified criteria. Grants without
conditions (or with `conditions: null`) apply unconditionally, preserving
backward compatibility.

Conditions are keyed by scope entity type, and are currently supported for the
`proposalFieldValue` and `initiativeFieldValue` scopes. Each condition specifies
a `property`, an `operator`, and a `value`:

- **property**: The entity data property to evaluate (currently only
  `baseFieldCategory` is supported)
- **operator**: `in` for array membership match
- **value**: An array of strings

For example, to grant a funder view access to only budget-related proposal field
values:

```json
{
	"granteeType": "user",
	"granteeUserKeycloakUserId": "550e8400-e29b-41d4-a716-446655440000",
	"contextEntityType": "funder",
	"funderShortCode": "examplefunder",
	"scope": ["proposalFieldValue"],
	"verbs": ["view"],
	"conditions": {
		"proposalFieldValue": {
			"property": "baseFieldCategory",
			"operator": "in",
			"value": ["budget", "project"]
		}
	}
}
```

This grant allows the user to view proposal field values only for base fields
categorized as `budget` or `project`. Field values in other categories (e.g.,
`organization`, `evaluation`) would not be visible through this grant.

The equivalent grant keyed on `initiativeFieldValue` narrows initiative field
values the same way, and can likewise be held on the field value itself, on its
initiative, or on the initiative's changemaker.

Condition keys must be present in the grant's `scope` array. For instance, a
condition keyed on `proposalFieldValue` requires `proposalFieldValue` to be
included in the scope.

### Other Contexts

The permission system data model includes additional contexts
(`proposalVersion`, `applicationFormField`, `bulkUpload`) that can have
permission grants created. However, these contexts do not currently have
permission checks enforced in the codebase. Access to these entities is
controlled through the parent entity permissions described above (funder,
changemaker, opportunity, proposal, or application form).
