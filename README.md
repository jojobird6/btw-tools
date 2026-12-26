# btw-tools

A Claude Code mod that lets `/btw` side questions run commands.

The built-in `/btw` answers only from what is already in the conversation. With this mod, `/btw <question>` immediately starts a fork of the conversation with the same context, model and tools, and shows its work and answer in a window. The main turn keeps going, and the answer is not added to the main conversation.

## Use

- `/btw <question>`: ask something new, even while Claude is working
- Type in the reply field and press `Enter`: continue that side conversation, which keeps its own context; this works while it is still answering too
- `/btw`: reopen the window; from a fork, go back to the main conversation as well
- `f`: fork the side conversation and open it full size, in place of the main one, to carry on in the normal prompt box (`Tab` first). `/btw` goes back to the main conversation and leaves the fork working; `Esc` stops a fork that is working, and goes back from one that is not. `/tasks` reopens a fork
- `x`: stop the running question (`Tab` first)
- `p` / `n`: previous / next question (the last 10 are kept); press `Tab` first to leave the reply field
- `Esc`: close the window; a running question carries on

A fork made with `f` has everything the side conversation had, command output included. Unlike a side question, it may change files. The main conversation carries on behind it, and gets each of the fork's answers as background for its next turn, without being woken by them.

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
