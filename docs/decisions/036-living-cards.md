# 036: Questions drawn from the paper itself

Date: 16 December 2026. Status: built. Replaces the first cards, which came from the glossary and the map alone.

## The questions

A model writes them once for a paper, when asked, and they are kept:

- **Under the ink:** a sentence with its key words inked out. Typing on the ink fills them in.
- **Call the result:** what was set up; the reader guesses what happened.
- **Read the figure:** a figure cut from its page without its caption.
- **Spot the forgery:** three sentences, one altered.
- **Defend it:** a doubting reviewer, answered by typing or speaking. The map model judges the answer against points the paper makes.
- **Which paper?** something true of one paper and not of another. Only the daily five asks these.

Two kinds need no model and follow the map and terms as they change: **Missing link** and **Name the term**. The reader can also make cards from a highlight or a cut-out, or ask the chat for questions.

## Asking the chat

The chat model does not write questions. Asked for some, it replies with one line that says what they should cover and how many; the app hides that line, has the question writer make them under the same checks, and lists them in the answer. This works with any model that can chat, tools or not.

After an answer that teaches something worth remembering, the model names the topic on a last line, also hidden. The reader sees it as a button such as "Quiz me on the soft margin". Other answers have no button.

## Checks

A question is dropped unless code can tie its answer to the paper:

- inked words must be in the sentence exactly once;
- a right answer must share its words and all its numbers with the sentences around the one it cites, or follow from them;
- the model names only the words to swap in a forgery. Code makes the altered sentence, and the entailment model rejects one that is still true;
- tables are not asked about, as the parser cannot tell a table from its caption.

## How sure

Every answer comes with Guess, Think so or Certain, chosen before the answer shows.

- A right answer moves the card up one box, or two when certain. A lucky guess climbs no higher than the first box, or stays where it was. Boxes wait 1, 3, 7, 21 and 60 days.
- A wrong answer brings the card back the same day. Ones the reader was certain of come first.
- Skip records nothing: the question waits at the end of the round, and leaves it if skipped again.
- "I don't know" shows the answer and counts as a miss.
- The share of right answers at each level shows how well the reader judges what they know.

## Where questions turn up

- **The Cards window.** The status bar shows how far the round is and offers to write more.
- **The PDF margin,** when turned on. The passage stays inked until its question is answered.
- **The map,** when turned on. Topics fade as they are forgotten, and each with a question has a button that asks it.
- **Daily five** in the library: five questions mixed from papers read for at least three minutes, at most two from one paper while others have some.
- **Focus breaks.**

## Managing questions

The Cards window has two views: **Practice**, the round, and **All questions**, a searchable list grouped by when each is asked. The list hides answers until a question is opened.

- **Add** a question with its answer.
- **Edit** one. Each kind shows only what can change in it; the answers of a missing link or a forgery cannot, as they are tied to the map or to the altered sentence. The server refuses an edit that leaves a question without a possible answer. An edited card keeps its schedule, and a new map does not replace it.
- **Archive** one to stop it being asked anywhere while it stays in the list with its schedule.
- **Delete** one, with Undo. It stays in the database, hidden, so neither the map nor the model makes it again.

## Pictures

A question shows the figures it names. They are looked up when the cards are loaded, so older cards have them too. Figures named only by the source sentence or the explanation, and all tables, wait until the question is answered, as they may give the answer away. "Defend it" shows its source's figures at once, as the reader argues from them.

Where the parser found only a figure's caption, the picture is the empty space above it. That space can hold text the parser missed, so these figures are shown but no figure questions are set from them.

## Storage

Cards and answers are in the database. Progress kept in the browser before this is not carried over. Merging duplicates moves the reader's own cards to the kept paper.
