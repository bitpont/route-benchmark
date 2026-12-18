# Contribute to route-benchmark

Use Node.js 24 or newer. From a clean checkout, run the offline suite and example.

```sh
node --test
node cli.mjs examples/synthetic.json
```

## A first contribution

Document a paired example in which a provider has missing results for part of the window. Show what can be compared.

Check existing issues before starting. Include the expected behavior and a minimal regression test. Use synthetic inputs for tests. Cite the source and limits of any public dataset. Keep account information, secrets and private logs out of examples, reports and tests. Follow [security reporting](SECURITY.md) for private issues.

## Releases

Review changes on the first Monday of each month. Skip an unchanged project. Update VERSION, package.json and the changelog together. Include the test output and any compatibility notes in the pull request. A reviewed version change merged into main triggers publication after the workflow checks pass. Verify the archive and examples at the released tag.

See [LICENSE](LICENSE) for reuse terms.
