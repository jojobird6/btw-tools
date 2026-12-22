# btw-tools

A Claude Code mod that lets `/btw` side questions run commands.

The built-in `/btw` answers only from what is already in the conversation. With this mod, `/btw <question>` immediately starts a fork of the conversation with the same context, model and tools, and shows its work and answer in a window. The main turn keeps going, and the answer is not added to the main conversation.

## Use

- `/btw <question>`: ask, even while Claude is working
- `/btw`: reopen the window
- `x`: stop the running question
- `p` / `n`: previous / next question (the last 10 are kept)
- `Esc`: close the window; a running question carries on

If the window cannot be shown, `/btw` behaves as the built-in does.

The fork uses your session's permission mode. It is told not to change files unless the question asks for it, but that is an instruction, not a restriction.

## Install

At the prompt of a terminal session:

```
/plugin install btw-tools --marketplace jojobird6/btw-tools
```

Or from a shell:

```
claude plugin marketplace add jojobird6/btw-tools
claude plugin install btw-tools@btw-tools --scope user
```

Written against Claude Code 2.1.356.

## Test

```
claude plugin validate .
claude plugin test .
```
