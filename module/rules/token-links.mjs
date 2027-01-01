// Token link upkeep.
//
// Foundry stores "Link Actor Data" twice: on the actor's prototype (copied onto every token that is
// dragged out) and on each token already placed. Changing one never touches the other, so a fighter
// linked on one map came out unlinked on the next, which looked like tokens unlinking at random.
// Linking either side now carries over to the other. Unlinking is never carried over: that stays a
// deliberate per-token choice.

// Linking a placed token links its actor's prototype, so the next token dragged out stays linked.
export async function onTokenLinked(token, changed, userId) {
  if (changed.actorLink !== true || userId !== game.userId) return;
  const actor = game.actors.get(token.actorId);
  if (actor?.type !== "character" || actor.prototypeToken.actorLink || !actor.isOwner) return;
  await actor.update({ "prototypeToken.actorLink": true });
  ui.notifications.info(`${actor.name}: new tokens will now be linked to the character sheet too.`);
}

// Linking a prototype offers to link the tokens of that actor that are already on a map.
export async function onPrototypeLinked(actor, changed, userId) {
  if (foundry.utils.getProperty(changed, "prototypeToken.actorLink") !== true) return;
  if (userId !== game.userId || !game.user.isGM || actor.isToken || actor.type !== "character") return;
  await promptLinkPlacedTokens([actor]);
}

// Placed tokens that are unlinked although their actor's prototype is linked.
export function findUnlinkedTokens(actors = game.actors) {
  const ids = new Set(Array.from(actors).filter(actor => actor.type === "character" && actor.prototypeToken.actorLink).map(actor => actor.id));
  return game.scenes.contents.flatMap(scene => scene.tokens.filter(token => !token.actorLink && ids.has(token.actorId)));
}

export async function linkTokens(tokens) {
  for (const scene of new Set(tokens.map(token => token.parent))) {
    const updates = tokens.filter(token => token.parent === scene).map(token => ({ _id: token.id, actorLink: true }));
    await scene.updateEmbeddedDocuments("Token", updates);
  }
}

// Always asks first: a linked token shows the sheet's HITs and Ki instead of its own.
export async function promptLinkPlacedTokens(actors) {
  const tokens = findUnlinkedTokens(actors);
  if (!tokens.length) return false;
  const rows = tokens.map(token => `<li>${foundry.utils.escapeHTML(token.name)} (${foundry.utils.escapeHTML(token.parent.name)})</li>`).join("");
  const accepted = await foundry.applications.api.DialogV2.confirm({
    window: { title: "Link Placed Tokens" },
    content: `<p>These placed tokens are not linked, but their characters are set to use linked tokens:</p><ul>${rows}</ul><p>Link them now? They will show the character sheet's HITs, Ki and conditions instead of their own separate values.</p>`,
    yes: { label: "Link Tokens" },
    no: { label: "Leave Unlinked" },
    rejectClose: false
  });
  if (accepted) await linkTokens(tokens);
  return accepted === true;
}

// One-time repair for worlds that already drifted: characters that are clearly meant to be linked
// (assigned to a user, or already linked on a map) get a linked prototype, then the GM is asked
// about the leftover unlinked tokens.
export async function repairTokenLinks() {
  const linkedIds = new Set([
    ...game.users.map(user => user.character?.id),
    ...game.scenes.contents.flatMap(scene => scene.tokens.filter(token => token.actorLink).map(token => token.actorId))
  ]);
  const updates = game.actors
    .filter(actor => actor.type === "character" && linkedIds.has(actor.id) && !actor.prototypeToken.actorLink)
    .map(actor => ({ _id: actor.id, "prototypeToken.actorLink": true }));
  // skipLinkPrompt: one combined prompt below instead of one per actor.
  if (updates.length) await Actor.updateDocuments(updates, { skipLinkPrompt: true });
  await promptLinkPlacedTokens(game.actors);
}
