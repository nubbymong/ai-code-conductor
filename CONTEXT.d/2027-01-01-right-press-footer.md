## 2027-01-01 -- The right press check waits for Codex's footer (#1031)

The check of a right press on the real Codex read a word's place while the footer was still to come. Codex then moves its composer up, and the word moved while the check selected it, so no selection showed. The check now waits until the footer stands under the prompt. Only the test changed.
