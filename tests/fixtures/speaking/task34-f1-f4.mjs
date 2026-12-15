// Existing task 34 cases, copied from the validator regression fixture.
export const fixtures = {
  "F1": {
    "transcript": "My goal is run half marathon in spring and do more stamina. I meet my running group on Saturday morning for a 10km race. When I finish, I take a rest and start training more hard. If I don't work out, I stay home and do cycling instead. If I have more time, I will practice every day. I'm really look forward to finish the race.",
    "candidates": [
      {
        "original": "is run",
        "corrected_sentence": "is to run",
        "error_category": "word_order",
        "explanation": "Use \"to\" before the base verb after \"goal is\".",
        "severity": "major"
      },
      {
        "original": "half marathon",
        "corrected_sentence": "a half marathon",
        "error_category": "article",
        "explanation": "Use \"a\" before a singular countable noun.",
        "severity": "moderate"
      },
      {
        "original": "do more stamina",
        "corrected_sentence": "build up my stamina",
        "error_category": "collocation",
        "explanation": "Use build up stamina, not do stamina.",
        "severity": "moderate"
      },
      {
        "original": "I meet my running group",
        "corrected_sentence": "I'm meeting my running group",
        "error_category": "tense",
        "explanation": "Use the present continuous for a fixed arrangement.",
        "severity": "major"
      },
      {
        "original": "I take a rest",
        "corrected_sentence": "I'll take a rest",
        "error_category": "tense",
        "explanation": "Use will in the main clause for the future result.",
        "severity": "major"
      },
      {
        "original": "more hard",
        "corrected_sentence": "harder",
        "error_category": "word_choice",
        "explanation": "Use the comparative form harder.",
        "severity": "moderate"
      },
      {
        "original": "If I don't work out",
        "corrected_sentence": "If it doesn't work out",
        "error_category": "word_choice",
        "explanation": "Use \"it doesn't work out\" when a plan goes wrong.",
        "severity": "major"
      },
      {
        "original": "I stay home",
        "corrected_sentence": "I'll stay home",
        "error_category": "tense",
        "explanation": "Use will in the main clause for the future result.",
        "severity": "major"
      },
      {
        "original": "do cycling",
        "corrected_sentence": "go cycling",
        "error_category": "collocation",
        "explanation": "Use go cycling, not do cycling.",
        "severity": "moderate"
      },
      {
        "original": "I will practice every day",
        "corrected_sentence": "I will practise every day",
        "error_category": "spelling",
        "explanation": "In British English, practise is the verb.",
        "severity": "minor"
      },
      {
        "original": "I'm really look forward to finish",
        "corrected_sentence": "I'm really looking forward to finishing",
        "error_category": "tense",
        "explanation": "Use looking forward to + -ing.",
        "severity": "major"
      }
    ],
    "weekGrammar": "going to / will / present continuous for future plans; time clauses (when + present, will + infinitive)",
    "mustNotChange": ["If I have more time, I will"],
    "mustNotProduce": ["If I had more time, I would"]
  },
  "F2": {
    "transcript": "I think it's more better travel with a simple plan. When you will plan before your trip, you can to book cheap hotels and save time. For example, last summer I go to Madrid and book train tickets early and it were very easy. However, I don't like plan every hour because sometimes you want explore a nice street, so a small plan with free time are the best way.",
    "candidates": [
      {
        "original": "more better",
        "corrected_sentence": "better",
        "error_category": "word_choice",
        "explanation": "Use better, not more better.",
        "severity": "moderate"
      },
      {
        "original": "better travel",
        "corrected_sentence": "better to travel",
        "error_category": "word_order",
        "explanation": "Use to + verb after better.",
        "severity": "moderate"
      },
      {
        "original": "When you will plan",
        "corrected_sentence": "When you plan",
        "error_category": "tense",
        "explanation": "Use the present simple after when, not will.",
        "severity": "major"
      },
      {
        "original": "can to book",
        "corrected_sentence": "can book",
        "error_category": "word_order",
        "explanation": "Use the base verb after can, without to.",
        "severity": "moderate"
      },
      {
        "original": "I go to Madrid",
        "corrected_sentence": "I went to Madrid",
        "error_category": "tense",
        "explanation": "Use the past simple for a finished action.",
        "severity": "major"
      },
      {
        "original": "and book train tickets early",
        "corrected_sentence": "and booked train tickets early",
        "error_category": "tense",
        "explanation": "Use the past simple for a finished action.",
        "severity": "major"
      },
      {
        "original": "it were very easy",
        "corrected_sentence": "it was very easy",
        "error_category": "subject_verb",
        "explanation": "Use was with it.",
        "severity": "major"
      },
      {
        "original": "don't like plan",
        "corrected_sentence": "don't like planning",
        "error_category": "tense",
        "explanation": "Use -ing after like when talking about a general preference.",
        "severity": "moderate"
      },
      {
        "original": "want explore",
        "corrected_sentence": "want to explore",
        "error_category": "word_order",
        "explanation": "Use to + verb after want.",
        "severity": "moderate"
      },
      {
        "original": "a small plan with free time are the best way",
        "corrected_sentence": "a small plan with free time is the best way",
        "error_category": "subject_verb",
        "explanation": "Use is with a singular subject.",
        "severity": "major"
      }
    ],
    "weekGrammar": "comparatives and superlatives; past simple"
  },
  "F3": {
    "transcript": "I think some places becomes too popular because social media and cheap flights. When many people post photos of a beautiful beach on Instagram, everyone wants to visit that place. Also, budget airlines make it easy for travel on a weekend. For example, many famous cities in Europe is very crowded in summer because thousands of tourists visit the same streets. This make the city expensive for local people.",
    "candidates": [
      {
        "original": "places becomes",
        "corrected_sentence": "places become",
        "error_category": "subject_verb",
        "explanation": "Use become with a plural subject.",
        "severity": "major"
      },
      {
        "original": "because social media",
        "corrected_sentence": "because of social media",
        "error_category": "preposition",
        "explanation": "Use because of before a noun phrase.",
        "severity": "moderate"
      },
      {
        "original": "easy for travel",
        "corrected_sentence": "easy to travel",
        "error_category": "preposition",
        "explanation": "Use easy to + verb.",
        "severity": "moderate"
      },
      {
        "original": "cities in Europe is",
        "corrected_sentence": "cities in Europe are",
        "error_category": "subject_verb",
        "explanation": "Use are with a plural subject.",
        "severity": "major"
      },
      {
        "original": "This make",
        "corrected_sentence": "This makes",
        "error_category": "subject_verb",
        "explanation": "Use makes with this.",
        "severity": "major"
      }
    ]
  },
  "F4": {
    "transcript": "Tonight I plan to stay at home and cook simple food before relax. I probably put on a podcast while I chop vegetables and do pasta.",
    "candidates": [
      {
        "original": "before relax",
        "corrected_sentence": "before relaxing",
        "error_category": "tense",
        "explanation": "Use -ing after before.",
        "severity": "moderate"
      },
      {
        "original": "I probably put on",
        "corrected_sentence": "I'll probably put on",
        "error_category": "tense",
        "explanation": "Use will for a decision or plan about the future.",
        "severity": "moderate"
      },
      {
        "original": "do pasta",
        "corrected_sentence": "make pasta",
        "error_category": "collocation",
        "explanation": "Use make pasta, not do pasta.",
        "severity": "moderate"
      }
    ]
  }
};
