// Small parts that the voice race and the digit page share. Their look is in shared.css.

// The credit.
for (const p of document.querySelectorAll(".maker")) p.innerHTML = `© 2026 <b>Sanjay Pahari</b>. Affiliated with <svg class="ampixa" viewBox="60 240 3500 900" role="img" aria-label="Ampixa"><g transform="translate(0,920) scale(1,-1)"><path d="M149 -11V74H61V381H149V467H453V381H542V125H631V-11H503V74H453V-11ZM188 125H414V331H188Z"/></g><g transform="translate(692,920) scale(1,-1)"><path d="M61 -11V467H365V381H414V467H631V381H718V-11H592V331H453V-11H326V331H188V-11Z"/></g><g transform="translate(1471,920) scale(1,-1)"><path d="M61 -177V381H149V467H453V381H542V74H453V-11H188V-177ZM188 125H414V331H188Z"/></g><g transform="translate(2074,920) scale(1,-1)"><path d="M61 -11V467H188V-11ZM61 501V638H188V501Z"/></g><g transform="translate(2323,920) scale(1,-1)"><path d="M61 -11V125H149V211H237V246H149V331H61V467H188V381H276V297H326V381H414V467H542V331H453V246H365V211H453V125H542V-11H414V74H326V160H276V74H188V-11Z"/></g><g transform="translate(2926,920) scale(1,-1)"><path d="M149 -11V74H61V381H149V467H453V381H542V125H631V-11H503V74H453V-11ZM188 125H414V331H188Z"/></g></svg>`;

// What is worth knowing about a circuit: { Accuracy: ["89%", "213 of 240 ..."], ... }
function showFacts(facts) {
  document.getElementById("facts").innerHTML = Object.entries(facts).map(([name, [main, more]]) => `<div><dt>${name}</dt><dd>${main}<small>${more}</small></dd></div>`).join("");
}

// Bars with the votes for each answer. Returns the row buttons; showVotes fills them, or empties them if votes is null.
function voteRows(names, title, onClick) {
  return names.map((name, d) => {
    const row = document.getElementById("bars").appendChild(document.createElement("li")).appendChild(document.createElement("button"));
    row.innerHTML = `${name}<span></span><b></b>`; row.title = title(name); row.onclick = () => onClick(d);
    return row;
  });
}
function showVotes(rows, votes, most, winner) {
  rows.forEach((row, d) => {
    row.children[0].style.setProperty("--v", votes ? votes[d] / most : 0); row.children[1].textContent = votes ? votes[d] : "–";
    row.classList.toggle("win", d === winner);
  });
}
// "701 of 1,600 votes, 252 more than susto"
function explainVotes(votes, answer, most, names) {
  const second = votes.reduce((best, v, d) => d !== answer && (best < 0 || v > votes[best]) ? d : best, -1), lead = votes[answer] - votes[second];
  return `${votes[answer]} of ${most.toLocaleString("en")} votes, ${lead ? `${lead} more than` : "the same as"} ${names[second]}`;
}

// Views and likes, added up by Abacus (free, no account), for both pages together. Every time a page is opened is a view; each browser can like once.
// Only the real site counts. Run from your own computer, nothing is sent and the numbers stay hidden.
async function count(key, add) {
  const answer = await fetch(`https://abacus.jasoncameron.dev/${add ? "hit" : "get"}/freaktopus.github.io/${key}`);
  if (!answer.ok && answer.status !== 404) throw new Error("the counter did not answer");
  return answer.ok ? (await answer.json()).value : 0;                // 404: nobody has counted yet
}
async function showPeople(name) {
  const people = document.getElementById("people"), like = document.getElementById("like"), likes = name + "-likes", liked = "counted " + likes;
  const write = (box, number, word) => { box.querySelector("b").textContent = number.toLocaleString("en"); box.querySelector(".word").textContent = word; };
  const showLikes = (number, done) => { write(like, number, done ? "Liked" : "Like"); like.disabled = done; };
  const switched = sessionStorage.getItem("switched"); sessionStorage.removeItem("switched");      // a change of language loads the page again, but is no new view
  const views = await count(name, !switched);
  write(document.getElementById("viewcount"), views, views === 1 ? "view" : "views");
  const before = await count(likes, false);
  showLikes(before, Boolean(localStorage.getItem(liked)));
  like.onclick = async () => {
    showLikes(before + 1, true);                                     // at once: the answer can take a second
    try { const total = await count(likes, true); localStorage.setItem(liked, "yes"); showLikes(total, true); } catch { showLikes(before, false); }
  };
  people.hidden = false;
}
if (location.hostname === "freaktopus.github.io") showPeople("etched").catch(() => {});      // no answer: the numbers simply stay hidden
