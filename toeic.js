/* ==========================================================================
   toeic.js — Built-in TOEIC vocabulary for the English curricula.

   Words are grouped by the score bands of the official TOEIC certificate
   colours (Brown 220–465, Green 470–725, Blue 730–855, Gold 860–990).
   Each line is:  word | part of speech | short definition

   shared.js exposes these as the "TOEIC …" levels; no Google Sheet needed.
   ========================================================================== */

const TOEIC_VOCAB = (() => {
  const raw = {
    'toeic-brown': `
appointment|n.|a planned meeting at a set time
schedule|n.|a plan of times for events or tasks
receipt|n.|a paper showing that you have paid
colleague|n.|a person you work with
department|n.|one section of a company
salary|n.|fixed pay for work, usually monthly
available|adj.|free to be used or seen
delay|v.|to make something happen later
cancel|v.|to call off a planned event
reserve|v.|to book something in advance
deliver|v.|to bring goods to a place
purchase|v.|to buy
discount|n.|a reduction in the usual price
refund|n.|money given back to a customer
repair|v.|to fix something that is broken
borrow|v.|to take something you will give back
lend|v.|to let someone use something for a time
rent|v.|to pay to use something for a time
hire|v.|to give someone a job
apply|v.|to formally ask for a job or service
interview|n.|a formal meeting to assess a candidate
staff|n.|all the people working for an organization
luggage|n.|the bags you carry when travelling
passenger|n.|a person travelling in a vehicle
departure|n.|the act of leaving on a journey
arrival|n.|the act of reaching a place
fare|n.|the price of a journey
vacation|n.|time off work for rest or travel
invite|v.|to ask someone to come to an event
customer|n.|a person who buys goods or services
client|n.|a person who uses a professional's services
package|n.|a wrapped box sent by post
photocopy|v.|to copy a paper with a machine
document|n.|an official paper or file
form|n.|a paper with spaces to fill in
sign|v.|to write your name on a document
deadline|n.|the latest time to finish something
shift|n.|a set period of working time
overtime|n.|time worked beyond normal hours
lobby|n.|the entrance hall of a building
elevator|n.|a machine that carries people between floors
parking lot|n.|an outdoor area where cars are left
directions|n.|instructions on how to get somewhere
downtown|n.|the central business area of a city
reservation|n.|an arrangement to keep a table or room
bill|n.|a statement of money owed
cash|n.|money in coins or notes
ship|v.|to send goods to a customer
warehouse|n.|a large building for storing goods
announce|v.|to tell people something officially
notice|n.|a written message giving information
attend|v.|to be present at an event
participate|v.|to take part in something
instructions|n.|steps explaining how to do something
manual|n.|a book of instructions
equipment|n.|tools or machines needed for a task
supplies|n.|materials needed for daily work
confirm|v.|to make sure a plan is definite
remind|v.|to help someone remember
exchange|v.|to swap one item for another
receptionist|n.|a person who greets visitors at a desk
assistant|n.|a person who helps someone at work
headquarters|n.|a company's main office
branch|n.|a local office of a larger company
retire|v.|to stop working because of age
promote|v.|to move someone to a higher position
train|v.|to teach the skills for a job
lecture|n.|a talk given to teach a group
conference|n.|a large formal meeting, often over days
brochure|n.|a small booklet advertising something
advertisement|n.|a notice that promotes a product
forecast|n.|a prediction, e.g. of the weather
traffic|n.|vehicles moving along a road
commute|v.|to travel regularly to and from work
crowded|adj.|full of people
convenient|adj.|easy to use or fitting your plans
polite|adj.|showing good manners
urgent|adj.|needing attention immediately
additional|adj.|added; more than first planned
fragile|adj.|easily broken
technician|n.|a worker skilled with machines
hallway|n.|a passage inside a building
cafeteria|n.|a self-service restaurant at work or school
recipe|n.|instructions for cooking a dish
grocery|n.|a shop selling food and household goods
pharmacy|n.|a shop that sells medicine
appliance|n.|an electrical machine used at home
plumber|n.|a person who fixes water pipes
landlord|n.|a person who rents out a home
tenant|n.|a person who rents a home
`,
    'toeic-green': `
invoice|n.|a bill listing goods and the amount owed
budget|n.|a plan for how money will be spent
revenue|n.|income a business receives
expense|n.|money spent on something
estimate|n.|an approximate calculation
quote|n.|a stated price for a piece of work
negotiate|v.|to discuss in order to reach an agreement
contract|n.|a written legal agreement
candidate|n.|a person applying for a job
qualification|n.|a skill or certificate needed for a job
reference|n.|a statement about someone's abilities
recruit|v.|to find new people to join
orientation|n.|training that introduces new staff
evaluate|v.|to judge the quality or value of
performance|n.|how well someone does their work
feedback|n.|comments on how well something was done
efficient|adj.|working well without waste
productive|adj.|achieving a lot
inventory|n.|a complete list of stock held
supplier|n.|a company that provides goods
shipment|n.|a load of goods sent together
warranty|n.|a written promise to repair a product
merchandise|n.|goods for sale
retail|n.|the sale of goods to the public
wholesale|n.|selling goods in bulk to shops
consumer|n.|a person who buys goods for their own use
survey|n.|a set of questions to collect opinions
launch|v.|to introduce a new product
campaign|n.|a planned series of actions toward a goal
competitor|n.|a rival business
profit|n.|money gained after costs
agenda|n.|a list of items to discuss at a meeting
minutes|n.|the written record of a meeting
postpone|v.|to move to a later time
reschedule|v.|to change the time of a planned event
itinerary|n.|a detailed plan of a journey
accommodation|n.|a place to stay
venue|n.|the place where an event happens
registration|n.|the act of officially signing up
deposit|n.|a first payment to secure something
balance|n.|the amount of money in an account
transaction|n.|a single act of buying or selling
loan|n.|money borrowed that must be repaid
interest|n.|extra money paid for borrowing money
deduct|v.|to take an amount away from a total
reimburse|v.|to pay back money someone spent
allowance|n.|an amount of money given for a purpose
benefits|n.|extras given to staff besides pay
pension|n.|regular money paid after retiring
personnel|n.|the people employed by an organization
supervisor|n.|a person who oversees workers
executive|n.|a senior manager in a company
shareholder|n.|an owner of shares in a company
merger|n.|the joining of two companies
facility|n.|a building or place for a purpose
maintenance|n.|work to keep something in good condition
renovate|v.|to repair and improve a building
install|v.|to put equipment in place, ready to use
malfunction|v.|to fail to work properly
assemble|v.|to put the parts of something together
manufacture|v.|to make goods in large numbers
inspect|v.|to look at closely in order to check
regulation|n.|an official rule
comply|v.|to obey a rule or request
policy|n.|a set of rules an organization follows
procedure|n.|an official way of doing something
approve|v.|to officially agree to
authorize|v.|to give official permission for
submit|v.|to hand in for approval
draft|n.|an early version of a document
revise|v.|to change and improve a text
proofread|v.|to check a text for errors
attach|v.|to add a file to a message
forward|v.|to send a received message on
correspondence|n.|letters or emails exchanged
inquiry|n.|a request for information
complaint|n.|a statement that something is wrong
compensate|v.|to make up for a loss or harm
satisfaction|n.|the feeling of being pleased
loyal|adj.|staying faithful to a brand or person
eligible|adj.|allowed to do or receive something
mandatory|adj.|required by the rules
optional|adj.|available but not required
temporary|adj.|lasting only a short time
permanent|adj.|lasting for a long time or forever
annual|adj.|happening once a year
quarterly|adj.|happening every three months
projection|n.|an estimate of future figures
demonstrate|v.|to show how something works
handout|n.|a printed sheet given to an audience
workshop|n.|a short, hands-on training session
seminar|n.|a meeting for discussion and training
expand|v.|to grow larger
relocate|v.|to move to a new place
subsidiary|n.|a company owned by another company
`,
    'toeic-blue': `
allocate|v.|to give out for a particular purpose
amend|v.|to make small changes to a text
anticipate|v.|to expect and prepare for
assess|v.|to judge the value or quality of
audit|n.|an official check of financial records
consolidate|v.|to combine into a stronger whole
collaborate|v.|to work together on a project
commence|v.|to begin
comprehensive|adj.|including everything
concise|adj.|short and clear
confidential|adj.|meant to be kept secret
consecutive|adj.|following one after another
contingency|n.|a possible future event planned for
diversify|v.|to expand into new areas
endorse|v.|to publicly support or approve
enhance|v.|to improve the quality of
expedite|v.|to make something happen faster
facilitate|v.|to make a process easier
fluctuate|v.|to rise and fall irregularly
implement|v.|to put a plan into action
incentive|n.|something that encourages action
incur|v.|to become responsible for a cost
initiative|n.|a new plan to solve a problem
integrate|v.|to combine parts into a whole
liability|n.|a legal responsibility or debt
liaison|n.|a person who links two groups
logistics|n.|managing the movement of goods
mediate|v.|to help two sides reach agreement
milestone|n.|an important stage in a project
monitor|v.|to watch and check over time
negotiable|adj.|open to discussion
objective|n.|a goal you aim to achieve
obsolete|adj.|no longer in use; out of date
outsource|v.|to hire an outside company for work
overhead|n.|the regular costs of running a business
oversee|v.|to supervise
patent|n.|a legal right to an invention
pertinent|adj.|relevant to the matter
preliminary|adj.|coming before the main part
prioritize|v.|to rank tasks by importance
procurement|n.|the process of buying supplies
proficient|adj.|skilled and competent
prospective|adj.|likely to become; potential
provision|n.|a condition in an agreement
quota|n.|a fixed target or limit
rebate|n.|a partial refund
reconcile|v.|to make two records agree
redundant|adj.|no longer needed
referral|n.|sending someone on to another expert
reimbursement|n.|repayment of money spent
renewal|n.|extending an agreement for a new period
retain|v.|to keep
stakeholder|n.|anyone with an interest in a business
streamline|v.|to make simpler and more efficient
subsequent|adj.|coming after
surplus|n.|an amount more than what is needed
tentative|adj.|not yet final or certain
terminate|v.|to bring to an end
turnover|n.|the rate at which staff leave
undergo|v.|to experience a process
unanimous|adj.|agreed by everyone
verify|v.|to check that something is true
viable|adj.|able to work successfully
waive|v.|to choose not to require a fee or rule
adjacent|adj.|next to
accommodate|v.|to provide room for or meet the needs of
acquisition|n.|the purchase of another company
adhere|v.|to follow rules closely
advocate|v.|to publicly support
benchmark|n.|a standard used for comparison
breach|n.|the breaking of a rule or contract
collateral|n.|property pledged as security for a loan
commission|n.|pay based on the sales you make
compile|v.|to collect into one list or report
deficit|n.|the amount by which money falls short
delegate|v.|to give a task to someone else
discrepancy|n.|a difference between things that should match
dispatch|v.|to send off
equity|n.|the value of ownership in a company
fiscal|adj.|relating to public or company finances
inaugural|adj.|first in a series
itemize|v.|to list each item separately
leverage|v.|to use something to maximum advantage
memorandum|n.|an internal business note
`,
    'toeic-gold': `
ameliorate|v.|to make a bad situation better
arbitration|n.|settling a dispute through a neutral judge
ascertain|v.|to find out for certain
attrition|n.|gradual loss of staff who are not replaced
austerity|n.|strict cuts in spending
circumvent|v.|to find a way around a rule
commensurate|adj.|matching in size or degree
conglomerate|n.|a corporation made of many different businesses
contentious|adj.|likely to cause argument
corroborate|v.|to confirm with evidence
culminate|v.|to reach a final or highest point
curtail|v.|to cut short or reduce
delineate|v.|to describe precisely
deteriorate|v.|to become worse
disburse|v.|to pay out money from a fund
discretionary|adj.|left to one's own judgment
disseminate|v.|to spread information widely
divest|v.|to sell off a business or asset
due diligence|n.|careful research before a deal
exacerbate|v.|to make a problem worse
exorbitant|adj.|unreasonably high in price
expenditure|n.|the amount of money spent
feasible|adj.|possible to do
foreclose|v.|to take property when a loan is unpaid
fraudulent|adj.|dishonest and intended to deceive
impending|adj.|about to happen
impartial|adj.|treating all sides equally
imperative|adj.|extremely important; essential
indemnify|v.|to protect against loss or damage
insolvent|adj.|unable to pay debts
intermittent|adj.|stopping and starting
jeopardize|v.|to put at risk
lucrative|adj.|producing a lot of profit
mitigate|v.|to make less severe
moratorium|n.|a temporary ban on an activity
negligible|adj.|too small to matter
nominal|adj.|very small; in name only
onerous|adj.|heavy and burdensome
oversight|n.|an error caused by not noticing something
paramount|adj.|more important than anything else
plausible|adj.|seeming reasonable
precedent|n.|an earlier case used as a guide
predecessor|n.|the person who held a job before
prerequisite|n.|something required beforehand
proliferate|v.|to increase rapidly in number
prudent|adj.|careful and sensible
ratify|v.|to formally approve an agreement
recession|n.|a period of economic decline
remuneration|n.|payment for work done
rescind|v.|to officially cancel a decision
restitution|n.|repayment for loss or damage
scrutinize|v.|to examine very closely
solicit|v.|to ask for business, input or money
stagnant|adj.|not growing or developing
stipulate|v.|to state as a requirement
stringent|adj.|strict and precise
substantiate|v.|to provide proof for
succinct|adj.|briefly and clearly expressed
superfluous|adj.|more than is needed
tenure|n.|the period of holding a position
ubiquitous|adj.|found everywhere
unprecedented|adj.|never done or known before
volatile|adj.|liable to change rapidly
warrant|v.|to justify or deserve
windfall|n.|an unexpected gain of money
abate|v.|to become less intense
accrue|v.|to build up over time
adjourn|v.|to pause a meeting until later
amortize|v.|to pay off a debt in instalments
annul|v.|to declare legally invalid
appraise|v.|to estimate the value of
arrears|n.|money that is overdue and unpaid
bolster|v.|to support or strengthen
candor|n.|openness and honesty
clientele|n.|a business's customers as a group
collusion|n.|secret cooperation in order to cheat
compliance|n.|obeying rules or standards
concession|n.|something given up in a negotiation
consortium|n.|an association of companies
deferral|n.|postponement to a later time
depreciation|n.|a fall in value over time
diligent|adj.|careful and hard-working
embezzle|v.|to steal money you were trusted with
envisage|v.|to imagine as a future possibility
expedient|adj.|convenient, though not ideal
fiduciary|adj.|involving trust over another's money
`,
  };

  const out = {};
  Object.keys(raw).forEach(id => {
    out[id] = raw[id].trim().split('\n').map(line => {
      const [vocab, pos, meaning] = line.split('|').map(s => (s || '').trim());
      return { vocab, pinyin: '', pos, meaning, pass: 0, lang: 'en' };
    }).filter(w => w.vocab && w.meaning);
  });
  return out;
})();

/* ==========================================================================
   Sentence & grammar items (TOEIC Part 5 style), per band.
   Each line is:  skill | sentence with ___ | correct | wrong | wrong | wrong | why
   For the "Sentence" skill the prompt is a question and the options are
   whole sentences (spot the grammatically correct one).
   ========================================================================== */

const TOEIC_GRAMMAR = (() => {
  const raw = {
    'toeic-brown': `
Tense|Ms. Lee ___ to the office by bus every morning.|goes|go|going|gone|A daily routine takes the simple present; he/she/it adds -s.
Tense|We ___ the new printer yesterday afternoon.|installed|install|will install|have installed|"Yesterday" marks a finished past time, so use the simple past.
Tense|The manager is busy right now; she ___ with a client.|is meeting|meets|met|has met|"Right now" signals an action in progress: present continuous.
Tense|The shuttle bus ___ at 9 a.m. tomorrow.|will leave|left|has left|was leaving|"Tomorrow" points to the future: will + base verb.
Tense|How long ___ you worked at this company?|have|did|are|do|"How long … worked" asks about time up to now: present perfect.
Preposition|The meeting will start ___ 10 o'clock.|at|on|in|by|Use "at" with clock times.
Preposition|Our store is closed ___ Sundays.|on|at|in|for|Use "on" with days of the week.
Preposition|The new branch opened ___ 2019.|in|on|at|to|Use "in" with years and months.
Preposition|Please leave the documents ___ my desk.|on|at|in|of|Use "on" for a surface.
Pronoun|Mr. Tan asked ___ assistant to book a taxi.|his|him|he|himself|A possessive adjective comes before a noun.
Pronoun|The visitors introduced ___ at the front desk.|themselves|them|their|they|When subject and object are the same people, use a reflexive pronoun.
Agreement|Each of the employees ___ a parking permit.|has|have|having|are having|"Each" is singular, so the verb is "has".
Agreement|The new chairs in the lobby ___ very comfortable.|are|is|was|be|The subject "chairs" is plural, so use "are".
Article|She is ___ engineer at a car company.|an|a|the|some|Use "an" before a vowel sound.
Quantifier|There isn't ___ coffee left in the break room.|much|many|a few|several|"Coffee" is uncountable, so use "much".
Quantifier|We received ___ calls about the sale this morning.|many|much|a little|less|"Calls" is a countable plural, so use "many".
Comparison|The new laptop is ___ than the old one.|lighter|light|lightest|more light|A short adjective takes -er before "than".
Comparison|This is the ___ hotel in the city.|largest|larger|large|most large|"The ___ in the city" needs the superlative.
Modal|All visitors ___ wear an ID badge.|must|must to|should to|musts|A modal is followed by the base verb: no "to", no -s.
Conjunction|I called the office, ___ nobody answered.|but|so|because|or|"But" joins two contrasting ideas.
Conjunction|The store was closed ___ it was a holiday.|because|but|although|so|"Because" introduces the reason.
Word form|Please read the instructions ___.|carefully|careful|care|caring|An adverb describes how you read.
Word form|The hotel staff were very ___.|helpful|help|helpfully|helped|After "were very", use an adjective.
Verb pattern|I really enjoy ___ with my team.|working|to work|work|worked|"Enjoy" is followed by a verb in -ing.
Verb pattern|We decided ___ a bigger meeting room.|to book|booking|book|booked|"Decide" is followed by to + verb.
Passive|The packages ___ every morning at 8.|are delivered|deliver|are delivering|delivers|The packages receive the action: be + past participle.
In context|Please keep your ___ in case you need a refund.|receipt|luggage|salary|lobby|A receipt is the proof of payment you need for a refund.
In context|The flight was ___ because of heavy snow.|delayed|hired|borrowed|signed|Bad weather makes a flight late: it is delayed.
In context|Our office is on the fifth floor, so please take the ___.|elevator|warehouse|cafeteria|brochure|An elevator carries people between floors.
In context|All ___ must attend the safety training on Monday.|staff|fares|receipts|supplies|"Staff" means the people who work there.
Sentence|Which sentence is correct?|She doesn't like coffee.|She don't like coffee.|She not like coffee.|She doesn't likes coffee.|He/she/it takes "doesn't" + base verb.
Sentence|Which sentence is correct?|There are three printers in the office.|There is three printers in the office.|There are three printer in the office.|There be three printers in the office.|Use "there are" + a plural noun.
`,
    'toeic-green': `
Tense|By the time the guests arrived, the caterers ___ the tables.|had set up|have set up|set up|will set up|An action finished before another past action takes the past perfect.
Tense|Ms. Ortiz ___ in the marketing department since 2018.|has worked|works|worked|is working|"Since + a point in time" takes the present perfect.
Tense|The new system ___ next month, according to the IT team.|will be launched|launched|has launched|was launching|Future time, and the system receives the action: will be + past participle.
Tense|While I ___ the report, the power went out.|was writing|wrote|am writing|have written|An ongoing past action interrupted by another: past continuous.
Word form|Applicants must submit their ___ by Friday.|applications|apply|applicable|applied|After "their", a noun is needed.
Word form|The training was ___ useful for new employees.|extremely|extreme|extremity|extremes|An adverb modifies the adjective "useful".
Word form|Mr. Kim gave a very ___ presentation.|informative|inform|information|informatively|An adjective describes the noun "presentation".
Word form|We need to ___ our customer service.|improve|improvement|improved|improving|After "to", use the base verb.
Preposition|The report must be submitted ___ Friday at the latest.|by|until|since|during|"By" means no later than a deadline.
Preposition|The store will be closed ___ the renovation.|during|while|among|since|"During" + noun; "while" would need a full clause.
Preposition|Ms. Ito is responsible ___ training new staff.|for|of|to|with|"Responsible for" is a fixed phrase.
Conjunction|___ the rain, the outdoor event went ahead as planned.|Despite|Although|Because|Even|"Despite" + noun; "although" needs a clause.
Conjunction|___ sales increased, profits fell slightly.|Although|Despite|Because of|Unless|"Although" + clause shows contrast.
Conjunction|You can pay either by credit card ___ by bank transfer.|or|nor|but|so|"Either … or" presents alternatives.
Relative|The client ___ called this morning wants a quote.|who|which|whose|whom|"Who" refers to a person who is the subject of the clause.
Relative|This is the warehouse ___ we store our inventory.|where|which|who|when|"Where" introduces a clause about a place.
Relative|The supplier ___ prices are lowest will win the contract.|whose|who|which|that's|"Whose" shows possession.
Passive|The contract ___ by both parties last week.|was signed|signed|has signed|was signing|Past time, and the contract receives the action: past passive.
Passive|All complaints ___ within 24 hours.|must be answered|must answer|must answering|must answered|Modal passive: modal + be + past participle.
Verb pattern|The manager suggested ___ the deadline.|extending|to extend|extend|extended|"Suggest" is followed by a verb in -ing.
Verb pattern|Please remember ___ the door when you leave.|to lock|locking|lock|locked|"Remember to do" means don't forget a future action.
Verb pattern|The CEO is looking forward to ___ the new team.|meeting|meet|met|be meeting|In "look forward to", "to" is a preposition, so use -ing.
Conditional|If the shipment arrives today, we ___ it tomorrow.|will deliver|delivered|would have delivered|deliver|First conditional: if + present, will + verb.
Conditional|If I ___ more time, I would join the workshop.|had|have|will have|would have|Second conditional: if + past, would + verb.
Comparison|This year's sales were ___ than last year's.|higher|high|highest|more high|A one-syllable adjective takes -er.
Comparison|The new model is ___ efficient than the old one.|more|most|much|very|A long adjective takes "more … than".
Agreement|The list of attendees ___ been updated.|has|have|are|were|The subject is "list" (singular), not "attendees".
Quantifier|Only ___ applicants met all the requirements.|a few|a little|much|less|"Applicants" is countable, so use "a few".
In context|Please ___ the attached invoice and sign it.|review|recruit|launch|relocate|You review (read and check) a document before signing.
In context|The conference ___ has been changed to the Grand Hotel.|venue|itinerary|warranty|pension|A venue is the place where an event happens.
In context|The product comes with a two-year ___.|warranty|minutes|agenda|deposit|A warranty promises repairs for a set period.
Sentence|Which sentence is correct?|I have lived here for five years.|I live here since five years.|I am living here since five years.|I have lived here since five years.|Duration up to now: present perfect + "for" + a length of time.
Sentence|Which sentence is correct?|The report was finished on time.|The report was finish on time.|The report were finished on time.|The report has finish on time.|Passive: was + past participle (finished).
`,
    'toeic-blue': `
Tense|By the end of this year, the company ___ three new branches.|will have opened|will open|has opened|opened|"By + a future time" takes the future perfect.
Tense|The engineers ___ on the project for six months before it was cancelled.|had been working|have been working|were worked|are working|An ongoing action up to a past point: past perfect continuous.
Tense|Sales ___ steadily since the new campaign began.|have been rising|rose|are rising|had risen|A trend from the past continuing now: present perfect continuous.
Word form|The merger requires the ___ of both boards.|approval|approve|approved|approvingly|After "the", a noun is required.
Word form|The figures were ___ higher than projected.|considerably|considerable|consideration|considerate|An adverb modifies the comparative "higher".
Word form|Our goal is to make the process more ___.|efficient|efficiency|efficiently|efficiencies|"Make something + adjective": more efficient.
Word form|Ms. Park's ___ to detail impressed the clients.|attention|attentive|attend|attentively|A noun follows the possessive "Ms. Park's".
Preposition|The proposal was revised in accordance ___ the board's advice.|with|to|for|by|"In accordance with" is a fixed phrase.
Preposition|All prices are subject ___ change without notice.|to|for|on|with|"Subject to" means "may be affected by".
Conjunction|___ you have any questions, please contact our support team.|Should|Unless|Whether|Although|"Should you …" is a formal way to say "If you …".
Conjunction|The project will fail ___ we secure more funding.|unless|if|whereas|so that|"Unless" means "if not".
Conjunction|___ the CEO nor the CFO attended the meeting.|Neither|Either|Both|Not only|"Neither … nor" joins two negatives.
Conjunction|The firm not only cut costs ___ increased its market share.|but also|and also|but|as well|"Not only … but also" is a fixed pair.
Relative|The candidate, ___ résumé was impressive, was hired immediately.|whose|who's|which|that|"Whose" shows possession; "who's" means "who is".
Relative|The report, ___ was submitted late, contained several errors.|which|that|what|whom|A clause between commas uses "which", never "that".
Passive|The new policy is expected ___ next quarter.|to be implemented|implementing|to implement|be implemented|Passive infinitive: to be + past participle.
Passive|The files ___ while the system was being updated.|were being transferred|were transferring|transferred|have been transfer|An ongoing past passive: were being + past participle.
Verb pattern|The supervisor had the technician ___ the printer.|repair|to repair|repaired|repairing|Causative "have someone do" takes the base verb.
Verb pattern|We look forward to ___ from you soon.|hearing|hear|heard|be heard|"To" is a preposition here, so a verb in -ing follows.
Verb pattern|Management is considering ___ the head office.|relocating|to relocate|relocate|relocation|"Consider" is followed by a verb in -ing.
Conditional|If we had ordered earlier, the parts ___ on time.|would have arrived|would arrive|will arrive|had arrived|Third conditional: if + had + pp, would have + pp.
Conditional|___ the contract been reviewed, the error would have been caught.|Had|If|Should|Were|"Had the contract been …" means "If the contract had been …".
Agreement|Neither of the proposals ___ acceptable to the client.|is|are|were|have|"Neither of" takes a singular verb in formal English.
Agreement|The number of complaints ___ dropped sharply.|has|have|are|were|"The number of" is singular; "a number of" is plural.
Modal|You ___ have told me about the change; I would have prepared.|should|must|can|will|"Should have + pp" is a past duty that was not done.
Comparison|The more we advertise, ___ our sales become.|the higher|higher|the highest|more high|The pattern is "the more …, the + comparative".
Quantifier|___ of the two offices has its own reception area.|Each|Every|All|Both|"Each of" works for two; "every" can't be followed by "of", and "all/both" need a plural verb.
In context|The marketing budget was ___ across three regional teams.|allocated|terminated|anticipated|verified|To allocate is to share out money for a purpose.
In context|Please keep this information strictly ___.|confidential|consecutive|redundant|preliminary|Confidential means it must be kept secret.
In context|The new software will ___ the approval process.|streamline|undergo|incur|retain|To streamline is to make simpler and faster.
Sentence|Which sentence is correct?|Hardly had the meeting started when the alarm rang.|Hardly the meeting had started when the alarm rang.|Hardly had the meeting start when the alarm rang.|Hardly did the meeting started when the alarm rang.|After an opening "Hardly", invert: had + subject + past participle.
Sentence|Which sentence is correct?|Having reviewed the figures, the director approved the budget.|Having reviewed the figures, the budget was approved.|Having review the figures, the director approved the budget.|Reviewed the figures, the director approved the budget.|The opening phrase must describe the subject (the director), not the budget.
`,
    'toeic-gold': `
Tense|By the time the audit ends, the firm ___ its records for a decade.|will have been keeping|will keep|has kept|kept|An ongoing action up to a future point: future perfect continuous.
Tense|It is high time the company ___ its pricing strategy.|revised|revises|revise|has revised|"It is high time + subject" takes the past tense for an overdue action.
Subjunctive|The board insisted that the CEO ___ present at the hearing.|be|is|was|being|After "insist that", use the base form (subjunctive).
Subjunctive|It is essential that every employee ___ the new guidelines.|follow|follows|followed|will follow|"It is essential that" takes the base form.
Word form|The talks ended in an ___ agreement acceptable to all parties.|amicable|amicably|amicability|amity|An adjective is needed before the noun "agreement".
Word form|The firm's ___ to the new regulations has been exemplary.|adherence|adhere|adherent|adhering|A noun follows the possessive "firm's".
Word form|The results were ___ consistent with our projections.|remarkably|remarkable|remark|remarked|An adverb modifies the adjective "consistent".
Word form|The panel praised the ___ of the proposal.|feasibility|feasible|feasibly|feasiblest|"The ___ of" requires a noun.
Preposition|The merger is contingent ___ regulatory approval.|upon|for|with|at|"Contingent upon" means "depending on".
Preposition|___ the terms of the lease, tenants must give 60 days' notice.|Under|Below|Among|Throughout|"Under the terms of" means "according to an agreement".
Conjunction|___ the market is volatile, we will proceed cautiously.|Given that|Even so|In spite of|Whereas|"Given that" means "considering the fact that".
Conjunction|The policy applies to all staff, ___ their seniority.|regardless of|despite of|in case of|whether|"Regardless of" + noun means "not affected by".
Relative|The consultants, most of ___ had worked abroad, adapted quickly.|whom|who|them|which|After "most of" in a relative clause, use "whom" for people.
Relative|The extent to ___ the policy succeeded remains unclear.|which|that|what|where|After a preposition, use "which", never "that".
Passive|The proposal is believed ___ by the committee last month.|to have been rejected|to be rejected|being rejected|to have rejected|A past action reported now takes the perfect passive infinitive.
Passive|The board will not vote until the report ___.|has been reviewed|will be reviewed|reviews|is reviewing|Time clauses use the present (perfect), not "will"; the report receives the action.
Inversion|Not only ___ the deadline, but they also exceeded the budget.|did they miss|they missed|they did miss|missed they|After an opening "Not only", put the auxiliary before the subject.
Inversion|Rarely ___ such a strong quarterly performance.|has the company seen|the company has seen|the company saw|saw the company|A negative adverb at the start triggers inversion.
Inversion|Only after the audit ___ the discrepancy.|did they discover|they discovered|they did discover|discovered they|An opening "Only after …" triggers inversion.
Conditional|___ it not for your continued support, the project would fail.|Were|Had|If|Should|"Were it not for" means "If it were not for".
Conditional|If the supplier ___ the error sooner, we would not be facing delays now.|had noticed|noticed|has noticed|would notice|Mixed conditional: a past condition with a present result.
Agreement|Each of the departments ___ required to submit a budget.|is|are|were|have been|"Each of" takes a singular verb.
Modal|The shipment ___ have arrived; the tracking shows it was delivered.|must|should|can't|would|"Must have + pp" is a confident conclusion about the past.
Modal|He ___ have approved the request; he was on leave that week.|can't|must|should|would|"Can't have + pp" means it is impossible that it happened.
Comparison|The second quarter was by ___ the most profitable.|far|much|very|more|"By far" intensifies a superlative.
Verb pattern|The CFO objected to ___ excluded from the discussion.|being|be|been|have been|"Object to" takes -ing; the passive form is "being + pp".
Verb pattern|The auditors made the firm ___ its accounts.|restate|to restate|restating|restated|Causative "make someone do" takes the base verb.
In context|The firm will ___ its stake in the subsidiary to reduce debt.|divest|ratify|corroborate|ameliorate|To divest is to sell off an asset or business.
In context|Rising costs have ___ the company's cash-flow problems.|exacerbated|mitigated|ascertained|delineated|To exacerbate is to make a problem worse.
In context|The fee was ___, so few customers accepted the offer.|exorbitant|negligible|prudent|impartial|Exorbitant means unreasonably high.
Sentence|Which sentence is correct?|The CEO, along with her advisers, is attending the summit.|The CEO, along with her advisers, are attending the summit.|The CEO, along with her advisers, attending the summit.|The CEO, along with her advisers, have attended the summit.|"Along with …" doesn't change the subject: the CEO (singular) is.
Sentence|Which sentence is correct?|Under no circumstances should confidential files leave the building.|Under no circumstances confidential files should leave the building.|Under no circumstances should confidential files leaving the building.|Under no circumstances confidential files leave should the building.|A negative opening phrase triggers inversion: should + subject + verb.
`,
  };

  const out = {};
  Object.keys(raw).forEach(id => {
    out[id] = raw[id].trim().split('\n').map((line, i) => {
      const [skill, prompt, correct, w1, w2, w3, why] = line.split('|').map(s => (s || '').trim());
      return { id: `${id}#${i}`, skill, prompt, options: [correct, w1, w2, w3], why };
    }).filter(g => g.skill && g.prompt && g.options.every(Boolean));
  });
  return out;
})();

/** Sentence/grammar items for a TOEIC level key (empty for anything else). */
function toeicGrammarItems(levelKey) {
  return (TOEIC_GRAMMAR[levelKey] || []).slice();
}
