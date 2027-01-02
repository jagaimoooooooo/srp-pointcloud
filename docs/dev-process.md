# 開発の進め方を決めた理由

`CONTRIBUTING.md` の決まりを選んだ理由。2026-12-26に調べた。出典の多くは実務家のブログや業者の記事で、対照実験ではない。

## ブランチ：main と develop と短い作業ブランチ

- 最初は `main` と短いブランチだけ（GitHub Flow）にした。マージするたびに公開してよいならこれが勧められていて、Git Flowを考えた本人も、継続的に出すチームにはもっと単純な流れを勧めている[^phparch][^dev-flows]
- 2026-12-26に `develop` を挟む流れに変えた（本人の決定）。AIがPRを人の承認なしでマージする範囲を広げたので、`main`（Pagesと変換ツールのReleasesに載る＝公開）の前に、人が決めて出す段を1つ置く。作業ブランチは `feature` を分けず、`develop` から直接切る
- 守りの強さは、公開の手前だけ厳しくする。`main` は人がマージし、保護ルールも全部付ける。`develop` は削除と強制pushだけ止め、PRと自動チェックは必須にしない。人の手が要るのは公開と、承認の決まり・権限に触れる自動化・版上げ・採否の判断だけになり、作業はAIだけで回る
- 弱点：PRが公開の分だけ増える。AIが速く多く書くとブランチが長生きして食い違いやすい[^agentic]ので、作業ブランチは短く保ち、`develop` から `main` へはこまめに出す
- 見直す時：公開のPRが溜まるようになったら、Pagesとは別の試し用の公開先を考える

## レビューの回数

- 2026-12-27に、自分のレビューは出す前の1回にし、範囲の外の指摘はいつでもイシューに分けることにした（本人の決定）。同じPRで自分の xhigh と相手の xhigh が同じところを見直し、決まりの文書の1文に xhigh を6回回しても隣の話の抜けが出続けた（#46）。直した分は相手が見直す（相手のいない「すぐマージしてよい」PRは自分で見直す）。往復の上限は置かない。上限で切ると、この変更が入れた不具合まで逃がしうる
- 同じ日に、`CONTRIBUTING.md` と `.claude/CLAUDE.md` は相手のAIの承認でよいことにした。人の承認は、自動化（`.github/`、hooks）と、マージ、push、承認、レビューの手順の決まりに残す。自分で自分の歯止めを緩められないように
- 同じ日に、「承認が要る」PRを出した本人の人の承認でもマージできるようにした（#106）が、本人が考え直して戻した。承認は今までどおり相手がする。CODEOWNERS で `review-check.mjs` と `py.mjs` を人の承認の群に分けた直し（#105）は残す
- 2026-12-28に、レビューの強さを xhigh にそろえるのをやめ、変えた場所で決めることにした（本人の決定、#112）。xhigh はレビュー役を何人も動かすので、文書や判定の数行の変更でもトークンを多く使っていた。強さを決めるのにエージェントは立てない（その分もトークンを使う）。決まりの文書（`CONTRIBUTING.md`、`REVIEW.md`、`.claude/CLAUDE.md`、`.claude/routines/`）は、隣の話の抜けが出やすかった（#46）ので xhigh に残す。レビューの手順も、自分で歯止めを緩められないよう、人の承認の群に入れた
- 2026-12-28に、表の強さを下げた（本人の決定、#127）。決まりの文書などは `high`、ほかのコードは `medium`、400行を超えるPRの上げ幅は `high` まで。文書だけは `medium` のまま。`xhigh` はトークンを使いすぎた。決まりの文書を `xhigh` に残した #112 の理由（隣の話の抜け、#46）は、相手の見直しで拾うことにして受け入れる。抜けがまた増えたら `xhigh` に戻す。
- 2027-01-02に、採用の判定が「採用できる」でない改良は、相手のAIの承認だけでは通せないことにした（本人の決定、#239）。前は、判定が人に任せた採否を、AIの承認だけで通せた。「人が決める」だけを挙げると、「採用できない」や「主な指標が3%以上良くなっていない」が抜けるので、全部を入れた。判定の決め方を変えるPRも同じ扱いにする
- 同じ日に、相手のAIのレビューは、どのPRも先に始めた1人分だけにした（本人の決定、#278）。それまでは、2人に頼むと、両方のAIが同じ commit を見ていた。直近60本のうち23〜28本で、同じ commit を2人分、32〜39回見ていた（出した側と相手側の数え方で幅がある）。通常のPRの14〜21回では、片方だけが重要な指摘を出したことは無かった。担当が止まると、だれも見ないままになるので、2時間で出した人が代える。弱点：人の承認が要るPR（そのときの範囲で、版上げ、自動化、決まり）の18回では、片方だけが重要を出したことが4回あり、1人にすると見逃しうる。見逃しが出たら、MAYOさんのOKか人の承認が要るPRだけ2人に戻す
- 同じ日に、人の承認を待つ範囲を狭めた（本人の決定、#278）。人の承認は1人で足りる。版上げ、採否、判定の決め方は、相手のAIの承認とMAYOさんのOKで通す。人の承認を残すのは、承認の決まり、それを守らせる仕組み、権限や公開に触れる自動化と、`main` への公開。試験をCIに足すような変更は、AIの承認でよい（`py.mjs` と `package.json` の `scripts` は、試験を弱める変更だけ人の承認にした。#105 の一部を戻した）。人を待つPRが10本たまり、開発が止まりかけたため。版上げは `develop` に入っても配られず（Pagesと変換ツールの公開は `main` へのpushか手での実行だけ）、`main` の前に人が止められる。弱点：形式の互換性が切れる変更を、ほかの2人が知らないまま `develop` に入れうる。MAYOさんがいないと版上げは進まない。MAYOさんが出したPRでは、出した本人とAIだけで版が上がる。見逃しが出たら、版上げを人の承認に戻す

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
