<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/ylkhayat/concierge/main/brand/logo-with-wordmark-dark.svg">
    <img alt="Concierge" height="96" src="https://raw.githubusercontent.com/ylkhayat/concierge/main/brand/logo-with-wordmark-light.svg">
  </picture>
</p>

**[Try it in your browser →](https://ylkhayat.github.io/concierge/)**

Concierge runs AI coding agents on your own machine and brings you only what needs you. They review the pull requests
you are asked to look at, work through the comments on yours, and turn your Linear tickets into pull requests. You read
and decide: nothing reaches GitHub until you click, unless you turn that on.

It uses the accounts you already have: Claude, ChatGPT (Codex), GitHub Copilot, or local models through Ollama. It is
free and open source.

## Install

You need [Docker](https://docs.docker.com/get-started/get-docker/).

```bash
git clone https://github.com/ylkhayat/concierge && cd concierge
docker compose up -d --build
```

Open http://127.0.0.1:4747. A short setup signs you in and picks your repositories. It then keeps itself up to date.

On Docker Desktop, first turn on *Settings → Resources → Network → Enable host networking*, or the page won't answer.
No Docker? Run `./install.sh`.

## What it does

- **Reviews.** Someone asks for your review and an agent prepares it, the gravest findings first. You keep or drop
  each one, then post.
- **Your pull requests.** Agents fix what reviewers and CI found and draft the replies, a whole stack at a time. One
  Publish pushes the fixes and posts the replies.
- **Tickets.** Pick Linear tickets and agents ship them as pull requests. The ticket's status follows the work.
- **The Board.** Every piece of work explained on one page: the problem, the solution, and how the code fits together.
- **Plans.** Turn a brief into a roadmap of epics and stories, and see what each change moves.
- **Skills.** Agents follow skills from any Git repository you add. Take the repository off the list and they are gone.

Agents use only the tools you allow, stop at a daily budget, and don't merge unless you let them.

## Before you give it your keys

Concierge listens on your machine only. Agents run as you, so give it the narrowest keys that work.
[Your data and your keys](docs/your-data.md) says where everything is kept and what to be careful with.

## More

- [Reference](docs/reference.md): settings, Docker, several machines, your own skills, your own fork
- [Contributing](CONTRIBUTING.md) · [Report a security problem](SECURITY.md) · [MIT license](LICENSE)
