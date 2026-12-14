// Audit only: this never changes a translated string or a game record.
export function hasOpportunityAttackCalque(english,russian){
 if(!/\bopportunity attacks?\b/i.test(english))return false;
 // A valid canonical term may be followed by the ordinary adverb
 // «по возможности». Remove only that complete term in this audit copy.
 const withoutApprovedTerm=russian.replace(/провоцированн[а-яё]*\s+атак[а-яё]*/gi,'');
 return /атак[а-яё]*\s+по\s+возможности/i.test(withoutApprovedTerm);
}
