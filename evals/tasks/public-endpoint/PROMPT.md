The website needs a price list that visitors can see without signing in. All tenants share the same plans. Add an entity `Plan` with a unique `code` (a String) and a `monthly_price` (Money), owned by a new module `plans`, and an endpoint `list_plans` in that module. `GET /plans` returns all plans, sorted by `code`.

You may change the contracts for this and accept the change.
