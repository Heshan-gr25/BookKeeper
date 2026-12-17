# Statement navigation

Customer and supplier statement links share `/statements` and select content with `tab=customers` or `tab=suppliers`. Sidebar selection and page content now derive from the current URL using the same tab normalizer. Omitted/invalid tabs default to customers.

Statement tabs are navigation links, so the URL, sidebar, page content, direct links and browser back/forward agree. Switching tabs remounts the statement content to reset the previous party selection and search. The shared sidebar uses live search parameters for query-based routes, including book links, inside a Suspense boundary required by Next.js prerendering.

Validation: five focused navigation regressions and all 135 frontend tests pass; type-check and production build pass. Lint reports only the statement page's four pre-existing non-null assertion warnings. Full Docker stack rebuilt and health checked. Browser automation could not attach because its access host was unavailable; no signed-in visual verification is claimed. Statement accounting calculations and data scope are unchanged.
