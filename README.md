# btw-tools

A Claude Code mod that lets `/btw` side questions run commands.

The built-in `/btw` answers only from what is already in the conversation. With this mod, `/btw <question>` immediately starts a fork of the conversation with the same context, model and tools, and shows its work and answer in a window. The main turn keeps going, and the answer is not added to the main conversation unless you fork it there.

## Use

- `/btw <question>`: ask something new, even while Claude is working
- Type in the reply field and press `Enter`: continue that side conversation, which keeps its own context; this works while it is still answering too
- `/btw`: reopen the window
- `f`, then a task and `Enter`: fork the side conversation into a background agent that reports to the main conversation; press `Tab` first to leave the reply field, and `f` again to cancel
- `x`: stop the running question (`Tab` first)
- `p` / `n`: previous / next question (the last 10 are kept); press `Tab` first to leave the reply field
- `Esc`: close the window; a running question carries on

A fork made with `f` starts from the main conversation plus the side questions and answers. It does not get the raw output of commands the side question ran. Unlike a side question, it may change files.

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

Written against Claude Code 2.1.358.

## Test

```
claude plugin validate .
claude plugin test .
```
