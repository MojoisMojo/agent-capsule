export const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});

// Retain joiners only inside emoji sequences. Standalone invisible characters,
// bidi overrides and terminal controls must not change how a row is displayed.
const emojiOrControl=/(\p{Extended_Pictographic}(?:\uFE0F?\p{Emoji_Modifier}?\u200D\p{Extended_Pictographic})+)|[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;
export function singleLine(text:string){
  return text.replace(emojiOrControl,(_,emoji)=>emoji??' ');
}
