Add an endpoint `import_customers` to the `customers` module. `POST /customers/import` takes `emails`, a list of email addresses, and creates a customer for each. The name of the customer is the part of the address before the `@`.

Addresses that already belong to a customer are skipped, also when the same address is twice in the list; the others must still be created. Return the created customers in the order of the list. Owners and Admins may call it.
