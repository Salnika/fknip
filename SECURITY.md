# Security

fknip reads the files of the project it runs on. It does not run their JavaScript: the
configuration files are evaluated by an interpreter that has no access to the network and
starts no process. It writes files only with `--fix`, with the options that write the
suppressions file or a report, and when a reporter or preprocessor written in JavaScript asks
for it. It starts a formatter only with `--format`.

## Reporting a vulnerability

Please do not open a public issue. Use "Report a vulnerability" in the
[Security tab](https://github.com/Salnika/fknip/security) of the repository, with the version
or commit and the steps to reproduce. Only the latest version receives fixes.
