/**
 * British spelling check over a whole learner text (Task 44 · items 2, 15, 23).
 *
 * Three outcomes, each deterministic:
 *  - `spellingFindings`: a misspelling with one safe correction. `certain`
 *    findings come from the authored list (common learner misspellings and a
 *    few real-word confusions in a fixed frame such as "strait away"); the
 *    others are a single close match and are still judged by the verifier.
 *  - `unknownWords`: words the dictionary does not know and nothing safe can
 *    be said about. The model is asked about them; they are never changed here.
 *  - `americanWords`: American spelling or vocabulary. Correct English, so a
 *    British tip and never an error.
 *
 * Server only: the dictionary is far too large for a client bundle.
 */
import britishWords from './dictionary/british-words.json' with { type: 'json' };
import { irregularVerbForOverRegularPast } from '../curriculum/past-participles.mjs';
import coreWords from './b1b2-wordlist.json' with { type: 'json' };

let dictionary = null;
const words = () => (dictionary ??= new Set(String(britishWords).split(' ')));
const CORE = new Set(coreWords.map((word) => String(word).toLowerCase()));

/** Everyday words the dictionary is missing or lists only with a capital. */
const EXTRA_WORDS = new Set(('wifi ok okay hi app apps vlog vlogs vlogger podcast podcasts blog blogs selfie selfies gig gigs tapas paella tortilla churros siesta fiesta sangria croqueta croquetas gazpacho sobremesa '
  + 'cava masia calçots castellers castell sardana correfoc plaza playa barrio metro tram ebook ebooks ebike ebikes eco fintech startup startups coworking coliving homeworking upskill upskilling reskill reskilling chatbot chatbots '
  + 'livestream crowdfunding microplastics rewilding greenwashing glamping staycation staycations binge offline online email emails internet online am pm etc eg ie vs tv dj uk us eu cv id gps ai it diy faq bbq km kg cm mm ml mg kwh '
  + 'christmas easter mum mums dad dads grandma grandpa').split(/\s+/));

// Common learner misspellings, British target. Whole words only.
const MISSPELLINGS = new Map(Object.entries({
  accomodate: 'accommodate', accomodation: 'accommodation', acommodation: 'accommodation', accommodacion: 'accommodation', acomodation: 'accommodation',
  accross: 'across', acros: 'across', acheive: 'achieve', achive: 'achieve', acheived: 'achieved', achived: 'achieved', acording: 'according',
  activitys: 'activities', actualy: 'actually', actualiy: 'actually', acttually: 'actually', adress: 'address', adresses: 'addresses', advertisment: 'advertisement',
  afraidness: 'fear', agresive: 'aggressive', aggresive: 'aggressive', allready: 'already', alredy: 'already', alrigth: 'alright', altough: 'although', althought: 'although', allthough: 'although',
  ambient: null, amoung: 'among', ammount: 'amount', anoying: 'annoying', annoing: 'annoying', anwser: 'answer', aswer: 'answer', answere: 'answer', apartament: 'apartment', appartment: 'apartment', appartement: 'apartment',
  apear: 'appear', aplication: 'application', aplicate: 'apply', aply: 'apply', appreciatte: 'appreciate', apreciate: 'appreciate', approch: 'approach', aproach: 'approach', arguement: 'argument', arround: 'around', aroud: 'around', arive: 'arrive', arived: 'arrived', arrivé: 'arrive', artical: 'article',
  assistence: 'assistance', atention: 'attention', attencion: 'attention', atmosfere: 'atmosphere', atmosphear: 'atmosphere', atractive: 'attractive', atraction: 'attraction', autum: 'autumn', avaliable: 'available', availible: 'available', avalaible: 'available', awfull: 'awful',
  basicly: 'basically', beacause: 'because', becasue: 'because', becouse: 'because', becaus: 'because', beacuse: 'because', becuase: 'because', becose: 'because', beatiful: 'beautiful', beautifull: 'beautiful', beutiful: 'beautiful', beautyful: 'beautiful', begining: 'beginning', beggining: 'beginning', beginer: 'beginner',
  beleive: 'believe', belive: 'believe', beleave: 'believe', beleived: 'believed', benefic: 'beneficial', benifit: 'benefit', benefitial: 'beneficial', bycicle: 'bicycle', bicicle: 'bicycle', bigest: 'biggest', biger: 'bigger', bibliotec: 'library', borring: 'boring', bougth: 'bought', brocken: 'broken', brigde: 'bridge', brigth: 'bright', buisness: 'business', bussiness: 'business', busness: 'business', bussy: 'busy', bizy: 'busy', busyer: 'busier',
  calender: 'calendar', carear: 'career', carreer: 'career', carrer: 'career', carrear: 'career', carreers: 'careers', cathedrall: 'cathedral', catedral: 'cathedral', celebrat: 'celebrate', celler: 'cellar', center: null, centery: 'century', certainty: null, certainely: 'certainly', chalenge: 'challenge', challange: 'challenge', chalange: 'challenge', chalenges: 'challenges', challanges: 'challenges', chalenging: 'challenging', challanging: 'challenging',
  cheep: 'cheap', childs: 'children', childrens: 'children', choise: 'choice', chosed: 'chose', choosen: 'chosen', cinemma: 'cinema', clasmate: 'classmate', cleen: 'clean', clinick: 'clinic', clinc: 'clinic', cloths: null, colegue: 'colleague', collegue: 'colleague', coleague: 'colleague', colleage: 'colleague', collegues: 'colleagues', colegues: 'colleagues', coleagues: 'colleagues', comunication: 'communication', comunicate: 'communicate', communicacion: 'communication', comfortabel: 'comfortable', confortable: 'comfortable', comfotable: 'comfortable', confident: null, comming: 'coming', comitment: 'commitment', comited: 'committed',
  companys: 'companies', compleatly: 'completely', completly: 'completely', completley: 'completely', concious: 'conscious', concider: 'consider', confusionated: 'confused', conection: 'connection', conect: 'connect', congratulatons: 'congratulations', congratulation: null, consecuence: 'consequence', consecuences: 'consequences', consequense: 'consequence', constanly: 'constantly', convinient: 'convenient', convenint: 'convenient', conversasion: 'conversation', cookes: null, coudl: 'could', coud: 'could', countrys: 'countries', contry: 'country', cource: 'course', cuple: 'couple', creatif: 'creative', curiosities: null, custumer: 'customer', costumer: null, custumers: 'customers',
  dangerus: 'dangerous', dayly: 'daily', daugther: 'daughter', desease: 'disease', decission: 'decision', desicion: 'decision', decicion: 'decision', decisions: null, definately: 'definitely', definitly: 'definitely', definetly: 'definitely', defenitely: 'definitely', delicius: 'delicious', delicous: 'delicious', dependant: null, descision: 'decision', desition: 'decision', develope: 'develop', developped: 'developed', devlop: 'develop', developement: 'development', dificult: 'difficult', difficul: 'difficult', difficoult: 'difficult', dificulty: 'difficulty', dificulties: 'difficulties', diferent: 'different', diferents: 'different', differents: 'different', diffrent: 'different', diference: 'difference', diferences: 'differences', differnt: 'different', diner: null, dinning: 'dining', dinne: 'dinner', disapoint: 'disappoint', dissapoint: 'disappoint', disapointed: 'disappointed', dissapointed: 'disappointed', disapointing: 'disappointing', dissapointing: 'disappointing', dissapear: 'disappear', disapear: 'disappear', discusion: 'discussion', disscuss: 'discuss', doesnt: "doesn't", dont: "don't", didnt: "didn't", dosen: 'dozen', dosent: "doesn't", isnt: "isn't", wasnt: "wasn't", arent: "aren't", havent: "haven't", hasnt: "hasn't", wouldnt: "wouldn't", couldnt: "couldn't", shouldnt: "shouldn't", drinked: null, driveing: 'driving', durring: 'during',
  earlyer: 'earlier', easely: 'easily', easly: 'easily', eassy: 'easy', easyer: 'easier', ecological: null, ecconomic: 'economic', economicaly: 'economically', efective: 'effective', eficient: 'efficient', eficiently: 'efficiently', eigth: 'eighth', embarassed: 'embarrassed', embarrased: 'embarrassed', embarassing: 'embarrassing', embarrasing: 'embarrassing', enginer: 'engineer', enought: 'enough', enogh: 'enough', enviroment: 'environment', enviromental: 'environmental', envirnment: 'environment', enviorment: 'environment', enviroments: 'environments', equiped: 'equipped', equipement: 'equipment', especialy: 'especially', expecially: 'especially', specialy: 'especially', essencial: 'essential', essencially: 'essentially', evenning: 'evening', evening: null, eventualy: 'eventually', eventully: 'eventually', eventualmente: 'eventually', everibody: 'everybody', everithing: 'everything', everythink: 'everything', evry: 'every', exam: null, exans: 'exams', examn: 'exam', examns: 'exams', exellent: 'excellent', excelent: 'excellent', excercise: 'exercise', exercice: 'exercise', exercices: 'exercises', excercises: 'exercises', excersise: 'exercise', exept: 'except', excepcional: 'exceptional', exibition: 'exhibition', exhibicion: 'exhibition', exiting: null, exausted: 'exhausted', exaust: 'exhaust', existance: 'existence', expecialy: 'especially', expensif: 'expensive', expencive: 'expensive', experiense: 'experience', experince: 'experience', expirience: 'experience', experiance: 'experience', experienses: 'experiences', expresion: 'expression', extremly: 'extremely', extremley: 'extremely',
  facilitys: 'facilities', familys: 'families', familly: 'family', familiy: 'family', famos: 'famous', famouse: 'famous', fantastik: 'fantastic', fasion: 'fashion', favorit: 'favourite', favourit: 'favourite', febuary: 'February', finaly: 'finally', finnish: null, finnaly: 'finally', finnally: 'finally', finnished: 'finished', firends: 'friends', firend: 'friend', flexibilty: 'flexibility', flexibel: 'flexible', foriegn: 'foreign', foreing: 'foreign', foreigh: 'foreign', forein: 'foreign', forener: 'foreigner', foreiner: 'foreigner', fotos: 'photos', foto: 'photo', fourty: 'forty', freind: 'friend', freinds: 'friends', frends: 'friends', frend: 'friend', friendy: 'friendly', freindly: 'friendly', freindship: 'friendship', friendlly: 'friendly', frigde: 'fridge', fridgde: 'fridge', furnitures: null, futur: 'future', futher: 'further',
  garantee: 'guarantee', gaurantee: 'guarantee', generaly: 'generally', genneral: 'general', gole: 'goal', goverment: 'government', govermment: 'government', gouvernment: 'government', gramar: 'grammar', grammer: 'grammar', gratefull: 'grateful', greatful: 'grateful', guest: null, gidance: 'guidance', guitare: 'guitar', gimnasium: 'gym',
  habbit: 'habit', habits: null, hapened: 'happened', happend: 'happened', hapen: 'happen', happenned: 'happened', hapiness: 'happiness', happyness: 'happiness', happines: 'happiness', hapy: 'happy', hapily: 'happily', harrass: 'harass', healt: 'health', healty: 'healthy', helthy: 'healthy', healthly: 'healthy', heigth: 'height', helpfull: 'helpful', helpfully: null, hygene: 'hygiene', higiene: 'hygiene', hight: 'height', hollyday: 'holiday', hollidays: 'holidays', holliday: 'holiday', hollydays: 'holidays', holydays: 'holidays', hopefuly: 'hopefully', hopefull: 'hopeful', hospitall: 'hospital', hospitalety: 'hospitality', hotell: 'hotel', hous: 'house', housse: 'house', humour: null, hungary: null, hurryed: 'hurried',
  idependent: 'independent', independant: 'independent', indipendent: 'independent', imagen: 'image', imediately: 'immediately', immediatly: 'immediately', inmediately: 'immediately', inmediatly: 'immediately', imediatly: 'immediately', importent: 'important', importan: 'important', inportant: 'important', imposible: 'impossible', impresive: 'impressive', impresed: 'impressed', improuve: 'improve', improvment: 'improvement', incredable: 'incredible', incredibel: 'incredible', independance: 'independence', infact: 'in fact', influense: 'influence', informacion: 'information', imformation: 'information', inovative: 'innovative', inmigrant: 'immigrant', inspite: 'in spite', insted: 'instead', intead: 'instead', inteligent: 'intelligent', intelligente: 'intelligent', interesant: 'interesting', interessant: 'interesting', interesing: 'interesting', intresting: 'interesting', interessting: 'interesting', interesting: null, interessed: 'interested', intrested: 'interested', intereste: 'interest', invitacion: 'invitation', irresponsable: 'irresponsible', iland: 'island',
  jewelery: 'jewellery', jurney: 'journey', journy: 'journey', kitchin: 'kitchen', kichen: 'kitchen', knowlege: 'knowledge', knoledge: 'knowledge', knowledges: null, knwo: 'know',
  langage: 'language', languaje: 'language', lenguage: 'language', langauge: 'language', languaged: 'language', languages: null, lauch: 'launch', laught: 'laugh', lawer: 'lawyer', leasure: 'leisure', leisue: 'leisure', lenght: 'length', liason: 'liaison', libary: 'library', librery: 'library', litle: 'little', littel: 'little', likley: 'likely', lifes: null, lisence: 'licence', lonley: 'lonely', loveley: 'lovely', lovelly: 'lovely', luckly: 'luckily', luckyly: 'luckily', luxery: 'luxury', maintainance: 'maintenance', maintenence: 'maintenance', managment: 'management', manageing: 'managing', marriege: 'marriage', marrige: 'marriage', maried: 'married', mayority: 'majority', mesage: 'message', messege: 'message', mounth: 'month', mounths: 'months', montains: 'mountains', montain: 'mountain', mony: 'money', moneys: null, monney: 'money', moust: 'must', mision: 'mission', mispell: 'misspell', mistak: 'mistake', misstake: 'mistake', misstakes: 'mistakes', modren: 'modern', moovie: 'movie', musuem: 'museum', museeum: 'museum', muesum: 'museum', museam: 'museum', necesary: 'necessary', neccessary: 'necessary', neccesary: 'necessary', necessery: 'necessary', necessity: null, neighborood: 'neighbourhood', neighbourgh: 'neighbour', neighbourghs: 'neighbours', neigbour: 'neighbour', neigbours: 'neighbours', neigbourhood: 'neighbourhood', neighbourhod: 'neighbourhood', neighbourood: 'neighbourhood', nervious: 'nervous', nervos: 'nervous', neverthless: 'nevertheless', nigth: 'night', nigths: 'nights', nise: 'nice', noice: 'noise', noisse: 'noise', noisey: 'noisy', normaly: 'normally', noticable: 'noticeable', nowaday: 'nowadays', nowdays: 'nowadays', nowadais: 'nowadays', nomber: 'number', nurce: 'nurse',
  objetive: 'objective', objetives: 'objectives', ocasion: 'occasion', occassion: 'occasion', ocassion: 'occasion', occasionaly: 'occasionally', ocassionally: 'occasionally', ocean: null, ocurred: 'occurred', occured: 'occurred', ocurr: 'occur', oficial: 'official', ofice: 'office', oftenly: 'often', openning: 'opening', oportunity: 'opportunity', opportunitys: 'opportunities', oportunities: 'opportunities', oppurtunity: 'opportunity', opportunites: 'opportunities', opinnion: 'opinion', oposite: 'opposite', orginal: 'original', organice: 'organise', organisate: 'organise', organizate: 'organise', orquestra: 'orchestra', otherwice: 'otherwise', ourself: null, outdor: 'outdoor',
  parner: 'partner', particulary: 'particularly', particularily: 'particularly', pasport: 'passport', passanger: 'passenger', pacience: 'patience', pasionate: 'passionate', pationate: 'passionate', pavment: 'pavement', payed: 'paid', peaple: 'people', peple: 'people', pepole: 'people', poeple: 'people', peopel: 'people', perfecly: 'perfectly', perfom: 'perform', performence: 'performance', permited: 'permitted', persone: 'person', personaly: 'personally', personel: null, pharmacie: 'pharmacy', phisical: 'physical', fisical: 'physical', phisically: 'physically', plesure: 'pleasure', pleasent: 'pleasant', plesant: 'pleasant', polution: 'pollution', pollucion: 'pollution', populer: 'popular', posible: 'possible', possible: null, possibel: 'possible', posibility: 'possibility', posibilities: 'possibilities', possibilitys: 'possibilities', potatos: 'potatoes', tomatos: 'tomatoes', practicaly: 'practically', prefered: 'preferred', preferd: 'preferred', prepair: 'prepare', presion: 'pressure', pressur: 'pressure', prety: 'pretty', privite: 'private', privilige: 'privilege', probaly: 'probably', probabely: 'probably', probabily: 'probably', probablly: 'probably', problema: 'problem', problemas: 'problems', probleme: 'problem', proffesional: 'professional', profesional: 'professional', professionnal: 'professional', proffesor: 'professor', profesor: 'professor', programm: 'programme', promiss: 'promise', pronounciation: 'pronunciation', propperly: 'properly', propose: null, prices: null, publick: 'public', publicity: null, puntual: 'punctual', punctuall: 'punctual',
  qualitys: 'qualities', qualyty: 'quality', cuality: 'quality', questionaire: 'questionnaire', quicly: 'quickly', quikly: 'quickly', quite: null, realy: 'really', reallity: 'reality', realice: 'realise', realiced: 'realised', reccomend: 'recommend', recomend: 'recommend', recommand: 'recommend', reccommend: 'recommend', recomended: 'recommended', reccomended: 'recommended', recomendation: 'recommendation', recomendations: 'recommendations', recieve: 'receive', recive: 'receive', receve: 'receive', recieved: 'received', recived: 'received', recepcion: 'reception', recicle: 'recycle', recicling: 'recycling', reciclying: 'recycling', refered: 'referred', refrigerador: 'fridge', regulary: 'regularly', relacion: 'relation', relationchip: 'relationship', relashionship: 'relationship', relaxe: 'relax', relevent: 'relevant', religous: 'religious', remenber: 'remember', remeber: 'remember', rember: 'remember', repeate: 'repeat', resently: 'recently', recenly: 'recently', recentely: 'recently', respectfull: 'respectful', responsable: 'responsible', responsability: 'responsibility', responsabilities: 'responsibilities', responsibilitys: 'responsibilities', responsibilty: 'responsibility', restaurante: 'restaurant', restaurent: 'restaurant', restorant: 'restaurant', resturant: 'restaurant', restuarant: 'restaurant', restaurents: 'restaurants', restorants: 'restaurants', resturants: 'restaurants', resum: null, rigth: 'right', rithm: 'rhythm', rythm: 'rhythm', routin: 'routine', rutine: 'routine', rutines: 'routines', runing: 'running', safty: 'safety', satisfyed: 'satisfied', sayed: 'said', scaried: 'scared', scedule: 'schedule', shedule: 'schedule', schedual: 'schedule', scholl: 'school', shcool: 'school', scool: 'school', sciencie: 'science', scientifique: 'scientific', seperate: 'separate', seperated: 'separated', seperately: 'separately', secuence: 'sequence', segurity: 'security', sensitif: 'sensitive', sensibel: 'sensible', servise: 'service', servises: 'services', sevral: 'several', severals: 'several', shoping: 'shopping', shoud: 'should', shoul: 'should', shure: 'sure', similiar: 'similar', simular: 'similar', simpaty: 'sympathy', sincerly: 'sincerely', sinceraly: 'sincerely', situacion: 'situation', sittuation: 'situation', sleept: 'slept', slowy: 'slowly', smal: 'small', smartfone: 'smartphone', sociaty: 'society', socity: 'society', soluction: 'solution', solucion: 'solution', solutionate: 'solve', somethig: 'something', somethink: 'something', sometime: null, sometimess: 'sometimes', somtimes: 'sometimes', someting: 'something', souvenier: 'souvenir', spanich: 'Spanish', speach: 'speech', especific: 'specific', specifik: 'specific', spectaculer: 'spectacular', espectacular: 'spectacular', stablish: 'establish', stoped: 'stopped', stoping: 'stopping', storys: 'stories', stranger: null, strenght: 'strength', streght: 'strength', stresfull: 'stressful', stresful: 'stressful', stressfull: 'stressful', studing: 'studying', studyed: 'studied', studie: 'study', studys: 'studies', sucess: 'success', succes: 'success', sucessful: 'successful', succesful: 'successful', successfull: 'successful', succesfull: 'successful', succesfully: 'successfully', sucessfully: 'successfully', sudenly: 'suddenly', suddently: 'suddenly', suficient: 'sufficient', sugest: 'suggest', sugested: 'suggested', suggestation: 'suggestion', sugestion: 'suggestion', sugestions: 'suggestions', sumer: 'summer', suport: 'support', supose: 'suppose', suposed: 'supposed', suprise: 'surprise', surprice: 'surprise', suprised: 'surprised', surprissed: 'surprised', suprising: 'surprising', sustainible: 'sustainable', sostenible: 'sustainable', swiming: 'swimming', swimm: 'swim',
  teached: null, tecnology: 'technology', technologie: 'technology', tecnologies: 'technologies', tecnological: 'technological', technologys: 'technologies', teh: 'the', temperture: 'temperature', temperatur: 'temperature', temporal: null, terrase: 'terrace', terible: 'terrible', thankfull: 'thankful', thant: 'than', thier: 'their', theirselves: 'themselves', themself: null, therfore: 'therefore', therefor: 'therefore', thougth: 'thought', thougt: 'thought', throught: 'through', trought: 'through', througth: 'through', tipical: 'typical', tipically: 'typically', typicall: 'typical', tyred: 'tired', tierd: 'tired', togheter: 'together', toghether: 'together', togeter: 'together', toguether: 'together', tolet: 'toilet', tomorow: 'tomorrow', tommorow: 'tomorrow', tommorrow: 'tomorrow', tonigth: 'tonight', tounge: 'tongue', touristic: null, turist: 'tourist', turists: 'tourists', turism: 'tourism', tourisim: 'tourism', tradicional: 'traditional', traditionnal: 'traditional', tradicion: 'tradition', tradicions: 'traditions', trafic: 'traffic', trafficc: 'traffic', trainning: 'training', tranquile: 'quiet', transfered: 'transferred', transpot: 'transport', trasport: 'transport', traveling: null, travell: 'travel', trully: 'truly', truely: 'truly', tryed: 'tried', trys: 'tries', twelth: 'twelfth',
  ugli: 'ugly', umbrela: 'umbrella', unbeleivable: 'unbelievable', unbelivable: 'unbelievable', unconfortable: 'uncomfortable', uncomfortabel: 'uncomfortable', understant: 'understand', undestand: 'understand', unfortunatly: 'unfortunately', unfortunatelly: 'unfortunately', unfortunetly: 'unfortunately', unforgetable: 'unforgettable', unforgettable: null, univeristy: 'university', universitys: 'universities', universidad: 'university', untill: 'until', unusal: 'unusual', usefull: 'useful', usefuly: 'usefully', usefullness: 'usefulness', usualy: 'usually', ussually: 'usually', usally: 'usually', usualiy: 'usually', vacacions: 'holidays', vacations: null, valuabel: 'valuable', vegetabels: 'vegetables', vegtables: 'vegetables', vehicule: 'vehicle', verry: 'very', vilage: 'village', villige: 'village', visitted: 'visited', visitting: 'visiting', voluntier: 'volunteer', volonteer: 'volunteer', voluntary: null, volunter: 'volunteer', volunters: 'volunteers', wellcome: 'welcome', wellcoming: 'welcoming', welcomming: 'welcoming', wellness: null, wendsday: 'Wednesday', wensday: 'Wednesday', wether: 'whether', wheather: 'weather', wheter: 'whether', wich: 'which', whit: 'with', wiht: 'with', witch: null, whitout: 'without', withouth: 'without', whithout: 'without', withs: null, wonderfull: 'wonderful', wonderfool: 'wonderful', workes: 'works', worryed: 'worried', worryes: 'worries', worring: 'worrying', wotk: 'work', woud: 'would', writen: 'written', writting: 'writing', writed: null, wroten: 'written', yestarday: 'yesterday', yesterdey: 'yesterday', yung: 'young', youngs: null, yuo: 'you', yours: null,
}).filter(([, target]) => target));

/** The rest of the sentence that a place in the text belongs to. */
const sentenceStart = (before) => before.slice(Math.max(...['.', '!', '?', '\n'].map((mark) => before.lastIndexOf(mark))) + 1);
const sentenceEnd = (after) => /^[^.!?\n]*/.exec(after)[0];
/** After an adjective that ends its phrase: "its cheap and …", not "its cheap flats". */
const ENDS = "(?=\\s*(?:[.,;:!?)]|$)|\\s+(?:to|for|that|when|because|but|so|if|in|at|on|with|now|here|there|today|than|as|enough)\\b)";
const EASY = 'important|easy|difficult|hard|good|great|nice|cheaper|better|possible|impossible|necessary|expensive|cheap|useful|safe|busy|quiet|cold|hot';

/**
 * A real word that is the wrong word in one fixed frame. The frame is the
 * proof, and these edits do not wait for the verifier, so (Task 48b) each frame
 * must rule out the correct English in its `keeps` sentence. A unit test reads
 * every one of them.
 */
export const CONFUSIONS = [
  { pattern: /\bstrait(?=\s+(?:away|ahead|on|to|home|after|into|forward|back)\b)/gi, to: 'straight',
    guard: (before) => !/\b(?:a|an|the|this|that|narrow|wide|every|each|its|of)\s$/i.test(before),
    keeps: 'The ferry crosses the strait to Morocco.' },
  { pattern: /(?<=\b(?:after|before|for|have|having|had|has|cook|cooking|cooked|make|making|made|eat|eating|ate|during|over|christmas|sunday|lunch and|lunch or|family)\s)diner\b(?!-|\s+(?:in|on|near|called|owner|where|that|next|food|breakfasts?|menus?|style|chain|chains|staff|is|was|has|opens|closes)\b)/gi, to: 'dinner',
    guard: (before, after) => !/\bfamily\s$/i.test(before) || !/\b(?:a|the|this|that|our favourite)\s+family\s$/i.test(before) && !/^\s+near\b/i.test(after),
    keeps: 'We went for diner food after the match.' },
  { pattern: /(?<=\b(?:your|my|some|any|his|their|our|good|useful|helpful|much|of|for|great|the|best|more|with|an|piece of|follow|need|give me|given me|gave me|giving me)\s)advise\b(?=\s*(?:[.,;:!?)]|$)|\s+(?:about|on|for|from|to|and|but|because|so|is|was|when|if|in|or|please|very|before|after|I|you gave|she gave|he gave)\b)/gi, to: 'advice',
    guard: (before) => !/\b(?:I|we|you|they|who|that)\s+(?:follow|need)\s$/i.test(before) || !/\b(?:the|these|those|some|many|most)\s+[a-z]+\s+(?:(?:who|that)\s+)?(?:I|we|you|they)\s+(?:follow|need)\s$/i.test(before),
    keeps: 'The doctors I follow advise rest and water.' },
  { pattern: /(?<=\b(?:more|less|better|worse|bigger|smaller|easier|harder|cheaper|older|younger|quieter|safer|faster|slower|higher|lower|happier|busier|nicer|other|rather|[a-z]{3,}er)\s)then\b(?=\s+(?:(?:I|you|he|she|it|we|they)\s+(?:am|is|are|was|were|do|did|does|have|had|has|can|could|used|thought|think|expected|imagined|need|needed|want|wanted)\b|(?:the|a|an|my|your|his|her|our|their|other|ever|before|usual|usually|expected|one|two|three|people|this|that|[A-Z][a-z]+)\b))/g, to: 'than',
    // "If it is cheaper then we …", "Life was easier then in some ways": then is time or result.
    guard: (before) => !/\b(?:later|earlier|after|other|over|together|ever|never|however|summer|winter|dinner|teacher|computer|number|order|answer|brother|sister|mother|father|paper|letter|water|weather|corner|remember|offer|manager|member|partner|power|river|shower|september|october|november|december)\s$/i.test(before)
      && !/\b(?:if|when|once|unless|as soon as|until|while|whenever)\b/i.test(sentenceStart(before)),
    keeps: 'If it is cheaper then we can buy it.' },
  { pattern: /\b(?:loose|loosing)(?=\s+(?:my|your|his|her|our|their|the|a|weight|time|money|interest|contact|touch|control|everything)\b)/gi, to: (m) => (/ing$/i.test(m) ? 'losing' : 'lose'),
    guard: (before, after, word) => /\b(?:to|will|would|can|could|might|not|don't|didn't|I|we|you|they|am|are|is|was|were|of|and|without)\s$/i.test(before)
      && (/ing$/i.test(word) || !/\b(?:am|are|is|was|were|be|been|feel|felt|hang|hung|came|come|get|got)\s+(?:[a-z]+\s+){0,3}$|\b(?:isn't|aren't|wasn't|weren't)\s+(?:[a-z]+\s+){0,2}$/i.test(before) || /\b(?:to|will|would|can|could|might|don't|didn't)\s$/i.test(before)),
    keeps: 'My shoes were loose the first time I wore them.' },
  { pattern: new RegExp(`(?<=\\bit's\\s|\\bwas\\s|\\bis\\s|\\bare\\s|\\bwere\\s|\\bbeen\\s)to(?=\\s+(?:much\\b|(?:late|expensive|difficult|hard|loud|noisy|small|big|far|early|hot|cold|busy|tired|long|short|crowded)${ENDS}))`, 'gi'), to: 'too',
    keeps: 'My next trip is to cold countries.' },
  { pattern: /(?<=\bthere\s(?:are|were)\s)to(?=\s+many\b)/gi, to: 'too', keeps: 'The email is to many people in the office.' },
  { pattern: /(?<=\b(?:in|on|with|to|of|at|for|from|about|visit|love|like)\s)there(?=\s+(?:house|home|flat|family|friends|parents|children|kids|own|life|lives|job|jobs|work|car|dog|room|rooms|phones?|names?|ideas?|opinions?)\b)/gi, to: 'their',
    guard: (before, after) => !(/\bfrom\s$/i.test(before) && /^\s+(?:home|work)\b/i.test(after)),
    keeps: 'We walked from there home in the rain.' },
  { pattern: new RegExp(`(?<=\\bbecause\\s|\\band\\s|\\bbut\\s|\\bthat\\s|\\bso\\s|^|[.!?]\\s)its(?=\\s+(?:(?:a|an|the|not|been|because|my)\\b|worth\\s+(?:it|the|a|[a-z]+ing)\\b|time\\s+(?:to|for)\\b|(?:(?:very|really|so|too|quite|also|always)\\s+)?(?:${EASY})${ENDS}))`, 'gi'), to: "it's",
    keeps: 'The town is old and its very narrow streets are quiet.' },
  { pattern: /\ba\s+quite(?=\s+(?:place|street|area|town|village|life|flat|room|neighbourhood|neighborhood|beach|evening|night|weekend|corner)\b(?!-))/gi, to: 'a quiet',
    keeps: 'He is a quite street-smart person.' },
  { pattern: /\bwere(?=\s+(?:do you|did you|can I|can you|I live\b|I work\b|I was born))/gi, to: 'where',
    guard: (before) => !/\b(?:they|we|you|who|what|as)\s$/i.test(before),
    keeps: 'Leave things as they were I work better that way.' },
  { pattern: /(?<=\b(?:sunny|bad|good|nice|cold|hot|warm|lovely|terrible|the|rainy)\s)whether\b/gi, to: 'weather',
    guard: (before, after) => !/^\s+(?:or|to|we|I|you|they|he|she|it|the)\b/i.test(after) && !/\bor\b/i.test(sentenceEnd(after)),
    keeps: 'It is cold whether inside or outside.' },
  { pattern: /\bdesert(?=\s*(?:[,.!?]|and coffee|for|was delicious|menu))/gi, to: 'dessert',
    // Only next to food, and never in a landscape.
    guard: (before, after) => /\b(?:for|and|a|delicious|eat|ate|had|have|chocolate|the main course and)\s$/i.test(before) && !/\b(?:the|sahara|hot|in a|across a|across the)\s$/i.test(before)
      && /\b(?:eat|ate|eating|chocolate|cakes?|ice cream|main course|starter|lunch|dinner|restaurant|delicious|coffee|menu|meal|fruit|cheese|sweet)\b/i.test(`${sentenceStart(before)} ${sentenceEnd(after)}`)
      && !/\b(?:mountains?|sand|camels?|crossed|dry|landscape|beach(?:es)?|sahara|miles|kilometres)\b/i.test(`${sentenceStart(before)} ${sentenceEnd(after)}`),
    keeps: 'Almería has mountains and a desert.' },
];

/** Listed misspellings that are also real words, in the frame where they are right. */
const REAL_WORD_FRAMES = {
  cheep: (before) => /\b(?:birds?|chicks?|sparrows?)\s+(?:[a-z]+\s+)?$/i.test(before),
  whit: (before, after) => /\b(?:a|one|no|not one)\s$/i.test(before) || /^\s+(?:monday|sunday|week)\b/i.test(after),
};

const TOKEN = /[\p{L}]+(?:['’][\p{L}]+)*/gu;

/** Regular American → British pairs; correct English either way. */
const AMERICAN = new Map(Object.entries({
  color: 'colour', colors: 'colours', colored: 'coloured', colorful: 'colourful', favorite: 'favourite', favorites: 'favourites', favor: 'favour', honor: 'honour', humor: 'humour', labor: 'labour', neighbor: 'neighbour', neighbors: 'neighbours',
  neighborhood: 'neighbourhood', neighborhoods: 'neighbourhoods', behavior: 'behaviour', behaviors: 'behaviours', flavor: 'flavour', flavors: 'flavours', harbor: 'harbour', rumor: 'rumour', center: 'centre', centers: 'centres', theater: 'theatre', theaters: 'theatres',
  meter: 'metre', meters: 'metres', kilometer: 'kilometre', kilometers: 'kilometres', liter: 'litre', liters: 'litres', fiber: 'fibre', gray: 'grey', traveler: 'traveller', travelers: 'travellers', traveled: 'travelled', traveling: 'travelling',
  canceled: 'cancelled', canceling: 'cancelling', jewelry: 'jewellery', pajamas: 'pyjamas', tire: null, program: null, programs: null, check: null, defense: 'defence', offense: 'offence', license: null, catalog: 'catalogue', dialog: 'dialogue', skillful: 'skilful', fulfill: 'fulfil',
  enrollment: 'enrolment', mom: 'mum', moms: 'mums', airplane: 'aeroplane', aluminum: 'aluminium', cozy: 'cosy', donut: 'doughnut', plow: 'plough', gotten: 'got', analyze: 'analyse', analyzed: 'analysed', analyzing: 'analysing', paralyzed: 'paralysed', practicing: 'practising', practiced: 'practised',
  apartment: 'flat', apartments: 'flats', movie: 'film', movies: 'films', elevator: 'lift', elevators: 'lifts', sidewalk: 'pavement', sidewalks: 'pavements', vacation: 'holiday', vacations: 'holidays', cookie: 'biscuit', cookies: 'biscuits', soccer: 'football', truck: 'lorry', trucks: 'lorries',
  subway: 'underground', garbage: 'rubbish', trash: 'rubbish', closet: 'wardrobe', faucet: 'tap', highway: 'motorway', highways: 'motorways', downtown: 'city centre', roommate: 'flatmate', roommates: 'flatmates', cellphone: 'mobile phone', eggplant: 'aubergine', zucchini: 'courgette',
}).filter(([, target]) => target));

const matchCase = (source, target) => {
  if (source.length > 1 && source === source.toUpperCase()) return target.toUpperCase();
  return /^\p{Lu}/u.test(source) ? target.charAt(0).toUpperCase() + target.slice(1) : target;
};

/** The British form of an American spelling or word, or null. */
export function britishFormOf(word) {
  const lower = String(word ?? '').toLowerCase();
  const listed = AMERICAN.get(lower);
  if (listed) return listed;
  const ize = /^([a-z]{3,})(iz)(e|es|ed|ing|er|ers|ation|ations)$/.exec(lower);
  if (ize && !words().has(lower)) {
    const british = `${ize[1]}is${ize[3]}`;
    if (words().has(british)) return british;
  }
  return null;
}

/** American spelling or vocabulary in the text: [{ american, british }]. */
export function americanWords(text) {
  const seen = new Map();
  for (const match of String(text ?? '').matchAll(TOKEN)) {
    const lower = match[0].toLowerCase();
    const british = britishFormOf(lower);
    if (!british || seen.has(lower)) continue;
    // A meter measures something; only the length is a metre.
    if (/^meters?$/.test(lower) && /\b(?:parking|gas|electricity|water|smart|taxi|light|heat)\s+$/i.test(text.slice(0, match.index))) continue;
    // A place or company name ("Rockefeller Center") keeps its own spelling.
    if (/^\p{Lu}/u.test(match[0]) && /\p{Lu}[\p{L}'’]*\s+$/u.test(text.slice(0, match.index))) continue;
    seen.set(lower, { american: lower, british });
  }
  return [...seen.values()];
}

/** One calm line, or null: "In British English: color → colour, movie → film." */
export function britishTip(text) {
  const found = americanWords(text);
  return found.length ? `In British English: ${found.map(({ american, british }) => `${american} → ${british}`).join(', ')}.` : null;
}

export function isKnownWord(word) {
  const lower = String(word ?? '').toLowerCase().replace(/’/g, "'");
  if (lower.length < 3 || EXTRA_WORDS.has(lower) || CORE.has(lower) || words().has(lower) || britishFormOf(lower)) return true;
  if (/'/.test(lower)) return isKnownWord(lower.split("'")[0]);
  return false;
}

/** Damerau–Levenshtein distance, stopping early above `max`. */
export function editDistance(a, b, max = 3) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = [], previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = previous; previous = row;
  }
  return previous[b.length];
}

const DOUBLE = (word) => word.replace(/(.)\1+/g, '$1');

/** The one safe dictionary word next to a misspelling, or null. */
function closestWord(lower) {
  if (lower.length < 5) return null;
  // A lost or extra double letter is the clearest kind of slip.
  const near = [];
  for (const word of words()) {
    if (Math.abs(word.length - lower.length) > 1 || word[0] !== lower[0]) continue;
    if (editDistance(lower, word, 1) === 1) near.push(word);
  }
  const doubles = near.filter((word) => DOUBLE(word) === DOUBLE(lower));
  if (doubles.length === 1) return doubles[0];
  const core = near.filter((word) => CORE.has(word) || CORE.has(word.replace(/(?:ies)$/, 'y')) || CORE.has(word.replace(/(?:s|es|ed|d|ing|ly)$/, '')));
  if (core.length === 1) return core[0];
  return near.length === 1 ? near[0] : null;
}

/** True for a name: a capital letter away from the start of a sentence. */
function looksLikeName(text, at, word) {
  if (!/^\p{Lu}/u.test(word)) return false;
  const lead = text.slice(0, at);
  const sentenceStart = !lead.trim() || /[.!?:]["'”’)]*\s*$/.test(lead) || /\n\s*$/.test(lead);
  return !sentenceStart || new RegExp(`[^.!?\\n]\\s\\b${word}\\b`, 'u').test(text);
}

/** On a greeting or sign-off line every word may be a name. */
function onSignatureLine(text, at) {
  const start = text.lastIndexOf('\n', at - 1) + 1;
  const end = text.indexOf('\n', at);
  const line = text.slice(start, end < 0 ? text.length : end).trim();
  return text.includes('\n') && line.split(/\s+/).length <= 3 && !/[.!?]$/.test(line);
}

/** Every misspelling with a safe correction: { start, end, original, replacement, certain }. */
export function spellingFindings(text) {
  const source = String(text ?? '').replace(/’/g, "'");
  const out = [];
  const add = (start, original, replacement, certain) => {
    if (original === replacement || out.some((item) => start < item.end && item.start < start + original.length)) return;
    out.push({ start, end: start + original.length, original: String(text).slice(start, start + original.length), replacement, certain });
  };
  for (const { pattern, to, guard } of CONFUSIONS) {
    for (const match of source.matchAll(pattern)) {
      if (guard && !guard(source.slice(0, match.index), source.slice(match.index + match[0].length), match[0])) continue;
      add(match.index, match[0], matchCase(match[0], typeof to === 'function' ? to(match[0]) : to), true);
    }
  }
  for (const match of source.matchAll(TOKEN)) {
    const lower = match[0].toLowerCase();
    // Part of a web address, a handle or a hyphenated word.
    if (/[@#/\\_\d-]$/.test(source.slice(0, match.index)) || /^(?:[@/\\_\d-]|\.[a-z])/i.test(source.slice(match.index + match[0].length))) continue;
    if (onSignatureLine(source, match.index) && /^\p{Lu}/u.test(match[0]) && !MISSPELLINGS.has(lower)) continue;
    const listed = MISSPELLINGS.get(lower);
    if (listed) { if (!looksLikeName(source, match.index, match[0]) && !REAL_WORD_FRAMES[lower]?.(source.slice(0, match.index), source.slice(match.index + match[0].length))) add(match.index, match[0], matchCase(match[0], listed), true); continue; }
    if (isKnownWord(lower) || /[^a-z]/.test(lower) || looksLikeName(source, match.index, match[0])) continue;
    // "telled" is a verb form (told), not a spelling of "tilled".
    if (irregularVerbForOverRegularPast(lower)) continue;
    const close = closestWord(lower);
    if (close) add(match.index, match[0], matchCase(match[0], close), false);
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Words nothing here knows: names, foreign words or misspellings the model must judge. */
export function unknownWords(text) {
  const source = String(text ?? '');
  const known = new Set(spellingFindings(source).map((item) => item.original.toLowerCase()));
  const out = new Set();
  for (const match of source.matchAll(TOKEN)) {
    const lower = match[0].toLowerCase();
    if (known.has(lower) || isKnownWord(lower) || looksLikeName(source, match.index, match[0]) || onSignatureLine(source, match.index)) continue;
    out.add(match[0]);
  }
  return [...out].slice(0, 20);
}

/** True when the pair only repairs the spelling of one word. */
export function isSpellingPair(before, after) {
  const from = String(before ?? '').toLowerCase().replace(/’/g, "'").match(/[\p{L}']+/gu) ?? [];
  const to = String(after ?? '').toLowerCase().replace(/’/g, "'").match(/[\p{L}']+/gu) ?? [];
  if (from.length !== 1 || !to.length || to.length > 2) return false;
  if (isKnownWord(from[0])) return false;
  return to.every(isKnownWord) && editDistance(from[0], to.join(''), 4) <= Math.max(2, Math.floor(from[0].length / 3));
}
