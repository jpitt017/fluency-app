/**
 * Invented sentences for the Review word rules (no learner texts).
 * Each row: grammar point, card sentence, model answer, learner's answer, and
 * what the word rules must do with it:
 *   accept  certain: accept with no AI
 *   ai      not certain: matched false, so the AI checks it
 *   refuse  the mistake is proved: refuse with no AI
 */
export const RIGHT_ANSWERS = [
  // The six answers from the task.
  ['finished time', 'Yesterday I have seen Ana.', 'Yesterday I saw Ana.', 'I saw Ana yesterday.', 'accept'],
  ['comparative', 'He is more tall than me.', 'He is taller than me.', 'He is taller than I am.', 'ai'],
  ['modal', 'I must to go now.', 'I must go now.', 'I have to go now.', 'ai'],
  ['agree', 'I am agree with you.', 'I agree with you.', 'I completely agree with you.', 'ai'],
  ['finished time', 'She has been to Paris last year.', 'She went to Paris last year.', 'Last year she went to Paris.', 'accept'],
  ['finished time', 'I have moved to Leeds in 2023.', 'I moved to Leeds in 2023.', 'In 2023 I moved to Leeds.', 'accept'],
  // Time phrase, capitals and punctuation only.
  ['finished time', 'We have visited the museum last weekend.', 'We visited the museum last weekend.', 'last weekend, we visited the museum', 'accept'],
  ['past simple', 'They builded the bridge two years ago.', 'They built the bridge two years ago.', 'Two years ago they built the bridge.', 'accept'],
  ['past simple', 'My brother breaked his arm on Friday.', 'My brother broke his arm on Friday.', 'On Friday my brother broke his arm.', 'accept'],
  ['future', 'I will to start a new job next month.', 'I will start a new job next month.', 'Next month, I will start a new job.', 'accept'],
  ['third person', 'She work at the hospital every Saturday.', 'She works at the hospital every Saturday.', 'Every Saturday she works at the hospital.', 'accept'],
  ['articles', 'I bought new laptop yesterday.', 'I bought a new laptop yesterday.', 'yesterday i bought a new laptop', 'accept'],
  // A different word.
  ['prepositions', 'The train arrived to the station late.', 'The train arrived at the station late.', 'The train got to the station late.', 'ai'],
  ['uncountable', 'He gave me some useful informations.', 'He gave me some useful information.', 'He gave me some helpful information.', 'ai'],
  ['gerund', 'I enjoy to cook at home.', 'I enjoy cooking at home.', 'I like cooking at home.', 'ai'],
  ['conditional', 'If it will rain, we will stay at home.', 'If it rains, we will stay at home.', "If it rains, we won't go out.", 'ai'],
  ['phrasal verb', 'I look forward to meet your family.', 'I look forward to meeting your family.', "I can't wait to meet your family.", 'ai'],
  ['past perfect', 'The bus had went before I arrived.', 'The bus had gone before I arrived.', 'The bus had left before I arrived.', 'ai'],
  ['relative clause', 'The woman which lives here is a nurse.', 'The woman who lives here is a nurse.', 'The woman that lives here is a nurse.', 'ai'],
  ['quantifier', 'There is too much cars in this street.', 'There are too many cars in this street.', 'There are a lot of cars in this street.', 'ai'],
  // An extra or missing word.
  ['adverbs', 'She sings very beautiful.', 'She sings very beautifully.', 'She always sings very beautifully.', 'ai'],
  ['since and for', 'I live here since ten years.', 'I have lived here for ten years.', 'I have lived here for over ten years.', 'ai'],
  ['reported speech', 'He said me that he was tired.', 'He told me that he was tired.', 'He told me he was tired.', 'accept'],
  ['question form', 'Where you did go after work?', 'Where did you go after work?', 'So where did you go after work?', 'ai'],
  ['used to', 'I use to play tennis with my sister.', 'I used to play tennis with my sister.', 'I used to play tennis with my older sister.', 'ai'],
  ['present perfect', 'She has already ate her lunch.', 'She has already eaten her lunch.', 'She has eaten her lunch.', 'ai'],
  // Another structure or word order.
  ['passive', 'Someone has stole my bike.', 'Someone has stolen my bike.', 'My bike has been stolen.', 'ai'],
  ['passive', 'Somebody had broke the window.', 'Somebody had broken the window.', 'The window had been broken by somebody.', 'ai'],
  ['adverb order', 'I go always to the gym with Tom.', 'I always go to the gym with Tom.', 'Tom and I always go to the gym together.', 'ai'],
  ['past perfect', 'When we arrived, the shop has closed.', 'When we arrived, the shop had closed.', 'The shop had closed when we arrived.', 'ai'],
  ['conditional', 'If I had knew, I would help you.', 'If I had known, I would have helped you.', "If I'd known earlier, I'd have helped you.", 'ai'],
  ['conditional', "If I had knew the answer, I would tell you.", 'If I had known the answer, I would tell you.', "If I'd known the answer, I'd tell you now.", 'ai'],
  ['causative', 'I have cut my hair at the salon every month.', 'I have my hair cut at the salon every month.', 'I get my hair cut at the salon every month.', 'ai'],
  ['present perfect', 'I have never went to Rome.', 'I have never been to Rome.', "I've never visited Rome.", 'ai'],
  ['relative clause', 'I have spend the money I had.', 'I have spent the money I had.', 'The money I had went on rent.', 'ai'],
  ['noun after have', 'I have took some days off in May.', 'I have taken some days off in May.', 'I have leave in May.', 'ai'],
  ['indirect question', "I don't know where is the bank.", "I don't know where the bank is.", "I'm not sure where the bank is.", 'ai'],
  ['make and do', 'I made my homework before dinner.', 'I did my homework before dinner.', 'Before dinner, I did my homework.', 'ai'],
  ['so and such', 'It was a so good film.', 'It was such a good film.', 'The film was so good.', 'ai'],
  ['present continuous', 'Look! The baby sleeps.', 'Look! The baby is sleeping.', 'Look! The baby has fallen asleep.', 'ai'],
];

export const WRONG_ANSWERS = [
  // The card's own mistake is still there.
  ['finished time', 'Yesterday I have seen Ana.', 'Yesterday I saw Ana.', 'I have seen Ana yesterday.', 'refuse'],
  ['finished time', 'She has been to Paris last year.', 'She went to Paris last year.', 'Last year she has been to Paris.', 'refuse'],
  ['comparative', 'He is more tall than me.', 'He is taller than me.', 'He is much more tall than me.', 'refuse'],
  ['comparative', 'My flat is more bigger than yours.', 'My flat is bigger than yours.', 'My new flat is more bigger than yours.', 'refuse'],
  ['modal', 'I must to go now.', 'I must go now.', 'I must to go home now.', 'refuse'],
  ['agree', 'I am agree with you.', 'I agree with you.', 'I am agree with you completely.', 'refuse'],
  ['uncountable', 'He gave me some useful informations.', 'He gave me some useful information.', 'He gave me useful informations.', 'refuse'],
  ['gerund', 'I enjoy to cook at home.', 'I enjoy cooking at home.', 'I really enjoy to cook at home.', 'refuse'],
  ['third person', 'She have a dog and a cat.', 'She has a dog and a cat.', 'She have a cat and a dog.', 'refuse'],
  ['agreement', 'They was at the beach on Sunday.', 'They were at the beach on Sunday.', 'On Sunday they was at the beach.', 'refuse'],
  ['two mistakes', 'I must to finish my homeworks today.', 'I must finish my homework today.', 'I must to finish my homework today.', 'refuse'],
  ['articles', 'I bought new laptop yesterday.', 'I bought a new laptop yesterday.', 'Yesterday I bought new laptop.', 'refuse'],
  // A verb form that is wrong in every sentence.
  ['past simple', 'They builded the bridge two years ago.', 'They built the bridge two years ago.', 'They builded a bridge two years ago.', 'refuse'],
  ['past simple', 'I go to the cinema last night.', 'I went to the cinema last night.', 'I goed to the cinema last night.', 'refuse'],
  ['negatives', 'I no went to work on Monday.', "I didn't go to work on Monday.", "I didn't went to work on Monday.", 'refuse'],
  ['participle', 'I have wrote three emails.', 'I have written three emails.', 'I have writed three emails.', 'refuse'],
  ['participle', 'The bus had went before I arrived.', 'The bus had gone before I arrived.', 'The bus had went when I arrived.', 'refuse'],
  ['participle', 'She has already ate her lunch.', 'She has already eaten her lunch.', 'She has already eat her lunch.', 'refuse'],
  // Wrong, but the word rules cannot prove it: the AI must decide.
  ['finished time', 'I have moved to Leeds in 2023.', 'I moved to Leeds in 2023.', 'In 2023 I move to Leeds.', 'ai'],
  ['prepositions', 'The train arrived to the station late.', 'The train arrived at the station late.', 'The train arrived in the station late.', 'ai'],
  ['conditional', 'If it will rain, we will stay at home.', 'If it rains, we will stay at home.', 'If it would rain, we will stay at home.', 'ai'],
  ['phrasal verb', 'I look forward to meet your family.', 'I look forward to meeting your family.', 'I look forward meeting your family.', 'ai'],
  ['relative clause', 'The woman which lives here is a nurse.', 'The woman who lives here is a nurse.', 'The woman what lives here is a nurse.', 'ai'],
  ['quantifier', 'There is too much cars in this street.', 'There are too many cars in this street.', 'There are too much cars in this street.', 'ai'],
  ['since and for', 'I live here since ten years.', 'I have lived here for ten years.', 'I have lived here since ten years.', 'ai'],
  ['since and for', 'I live here since ten years.', 'I have lived here for ten years.', 'I live here for ten years.', 'ai'],
  ['reported speech', 'He said me that he was tired.', 'He told me that he was tired.', 'He said me he was tired.', 'ai'],
  ['question form', 'Where you did go after work?', 'Where did you go after work?', 'Where you went after work?', 'ai'],
  ['used to', 'I use to play tennis with my sister.', 'I used to play tennis with my sister.', 'I used to playing tennis with my sister.', 'ai'],
  ['indirect question', "I don't know where is the bank.", "I don't know where the bank is.", "I don't know where the bank.", 'ai'],
  ['so and such', 'It was a so good film.', 'It was such a good film.', 'It was so good film.', 'ai'],
  ['present continuous', 'The baby sleeps now.', 'The baby is sleeping now.', 'The baby sleeping now.', 'ai'],
  ['passive', 'The house was build in 1950.', 'The house was built in 1950.', 'The house built in 1950.', 'ai'],
  ['adverb order', 'I go always to the gym with Tom.', 'I always go to the gym with Tom.', 'Always I go to the gym with Tom.', 'ai'],
  // Easy to accept by mistake.
  ['meaning of that', 'I like that car more as this one.', 'I like that car more than this one.', 'I like car more than this one.', 'ai'],
  ['every and not', "I doesn't work every day.", "I don't work every day.", "Every day I don't work.", 'ai'],
  ['two clauses', 'He say he left yesterday.', 'He said he left yesterday.', 'Yesterday he said he left.', 'ai'],
  ['different subjects', 'She was left before I arrived.', 'She left before I arrived.', 'She left before arriving.', 'ai'],
  ['time as object', 'I will never to forget last summer.', 'I will never forget last summer.', 'Last summer I will never forget.', 'ai'],
  ['bare word', 'I have lost my keys before the trip started.', 'I had lost my keys before the trip started.', 'lost', 'ai'],
];
