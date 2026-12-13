Add an endpoint `get_open_amount` to the `customers` module. `GET /customers/:id/open-amount` returns, as an Int, the sum of the amounts of the customer's invoices that are sent but not paid, in minor units. Partial payments and currencies do not matter here. Everyone who may read customers may call it. A customer that does not exist gives `NotFound`.

The `customers` module must not be able to change invoices.
