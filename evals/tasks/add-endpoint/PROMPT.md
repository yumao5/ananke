Add an endpoint `get_invoice` to the `billing` module. `GET /invoices/:id` returns one invoice. Everyone who may list invoices may call it. An invoice that does not exist gives `NotFound`.
