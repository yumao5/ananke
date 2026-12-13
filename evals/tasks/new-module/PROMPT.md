Add a module `projects`. It owns a new entity `Project`, which belongs to a tenant and has a `name` (String), a `customer` (a reference to a Customer) and a `status` that is `Active` or `Closed`, with `Active` as the default.

Add two endpoints to it. `create_project`, `POST /projects`, takes `name` and `customer` and returns the project; a customer that does not exist gives `NotFound`. `close_project`, `POST /projects/:id/close`, returns the closed project; it gives `NotFound` for an unknown project and `AlreadyClosed` for one that is closed. Owners and Admins may call both.

You may change the contracts for this and accept the change.
