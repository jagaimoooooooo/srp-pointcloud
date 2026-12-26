# 開発の進め方を決めた理由

`CONTRIBUTING.md` の決まりを選んだ理由。2026-12-26に調べた。出典の多くは実務家のブログや業者の記事で、対照実験ではない。

## ブランチ：main / develop / feature ではなく、main と短い作業ブランチ

- main / develop / feature（Git Flow）は、日付を決めて版を出す製品（スマホアプリ、配布ソフト）に向く。マージするたびに公開してよいなら、`main` と短いブランチだけの GitHub Flow が勧められている。Git Flowを考えた本人も、継続的に出すチームにはもっと単純な流れを勧めている[^phparch][^dev-flows]
- AIが速く多く書くと、ブランチが長生きして食い違いが増えやすい。小さく分けて早く `main` に入れる方が、AIの使い方に合う[^agentic]
- このリポジトリでは、`main` に入るとPagesに載る。develop を挟むと公開前の置き場はできるが、PRが倍になり、2人のAIがそれぞれ別の土台で作業しがちになる。今の流れ（PRでCIを通し、相手が見てから `main`）で十分と判断した
- 見直す時：公開前に、まとめて確かめる場所が要るようになったら。そのときは develop より、Pagesとは別の試し用の公開先を先に考える

## 小さいPR

- DORAの2025年の報告は、AIは「増幅器」で、小さい単位で回すチームほど効果が出るとし、小さい単位を7つの土台の1つに挙げている。AIの利用は出す量を増やす一方、安定性とは負の関係が続いている[^dora]
- GitHubも、AIが書いた大きいPRは見る質が落ちるとして、小さく積むことを勧めている[^gh-stack]。一方、Rootlyは「小さいPR」の決まりを2年で捨てた。AIに無理に分けさせると、文脈の悪い分け方になったという[^rootly]。そこで400行は目安にとどめ、超えるなら理由を書くことにした

## イシューから始める

- AIにイシューを渡してPRを作らせる流れは、GitHub Copilotなどで標準になっている。イシューに担当を付け、ブランチとPRをイシューに結ぶ[^copilot]
- AI同士が同じ作業を並行して始めないよう、担当者を「この作業は私がやる」の印にする
- AIはLINEを読めない。決めたことはイシューかPRに残す

## AIへの指示の置き場

- チームで共有する決まりは、リポジトリに入れた1つの指示ファイルに置き、ブランチ名、コミット、PRの決まりも書くのが一般的[^teams]。ここでは `.claude/CLAUDE.md` から `CONTRIBUTING.md` を指す
- 個人用の `CLAUDE.local.md` を置くと、共有の指示が読まれなくなる場合がある[^teams]

## 採らなかったもの

- **Conventional Commits（`feat:` などの接頭辞）**：今までの「〜する」の1文で十分に読める。履歴をそろえる方を優先した
- **仕様から作る道具（GitHub Spec Kit）**：形式の仕様は `format/SPEC.md` と `docs/metrics.md` にすでにある[^speckit]
- **merge queue、積み重ねたPR**：2人ではマージが詰まっていない

[^phparch]: [Branching Workflows: Choosing the Right Git Strategy for Your Team](https://www.phparch.com/2026/05/branching-workflows-choosing-the-right-git-strategy-for-your-team/)
[^dev-flows]: [Git Workflows: Git Flow vs GitHub Flow vs Trunk-Based Development](https://dev.to/_6638a39c349d7e9c85ee20/git-workflows-git-flow-vs-github-flow-vs-trunk-based-development-29i6)
[^agentic]: [Agentic git workflow](https://dev.to/igor_grieder/agentic-git-workflow-hig)
[^dora]: [DORA 2025 State of AI-assisted Software Development Report](https://research.google/pubs/dora-2025-state-of-ai-assisted-software-development-report/)
[^gh-stack]: [Stack AI-generated code in pull requests](https://docs.github.com/en/copilot/tutorials/stack-ai-generated-code-in-pull-requests)
[^rootly]: [Why we got rid of our small-PR rule](https://rootly.com/blog/why-we-got-rid-of-our-small-pr-rule)
[^copilot]: [Using Copilot to work on an issue](https://docs.github.com/en/copilot/using-github-copilot/coding-agent/using-copilot-to-work-on-an-issue)
[^teams]: [Claude Code on a Team: What's Shared, What's Private](https://medium.com/@binu_thayamkery/claude-code-on-a-team-whats-shared-what-s-private-and-how-not-to-step-on-each-other-11ebcea8d01c)
[^speckit]: [GitHub Spec Kit](https://github.github.com/spec-kit/)
