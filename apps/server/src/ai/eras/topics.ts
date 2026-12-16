import type { LessonTopic } from './types';

/**
 * Topics for guided rounds in lesson rooms: the events and realities of each
 * era that shaped what came after, the hard ones included.
 *
 * `then` is what people knew at the era's date, and the characters read it, so
 * it never mentions anything later. `next` is what happened afterwards; only
 * the present-day guide reads it. Both stick to well-established history:
 * dates, numbers and outcomes that historians agree on. Where the record is
 * argued over, they say so.
 */
export const ERA_TOPICS: Record<string, LessonTopic[]> = {
  '1920s': [
    {
      id: 'flood',
      title: 'The Great Flood',
      then: 'This spring the Mississippi River broke through its levees and flooded parts of seven states, driving hundreds of thousands of people from their homes, many of them Black sharecroppers. Commerce Secretary Herbert Hoover is running the relief effort and the papers praise him. The Chicago Defender reports that Black refugees in some camps, like the one at Greenville, Mississippi, are kept under armed guard and forced to work on the levees without pay.',
      next: 'It was the most destructive river flood in American history up to then. Congress passed the Flood Control Act of 1928, putting the federal government (the Army Corps of Engineers) in charge of the river. Hoover\'s fame from the relief work helped him win the presidency in 1928. The abuse of Black refugees, and Hoover\'s unkept promises to Black leaders about reforms, pushed more Black Southerners north in the Great Migration and helped start Black voters\' shift away from the Republican Party, which became decisive in the 1930s.',
    },
    {
      id: 'sacco-vanzetti',
      title: 'Sacco and Vanzetti',
      then: 'Two Italian immigrants and anarchists, Nicola Sacco and Bartolomeo Vanzetti, were sentenced to death in Massachusetts for a robbery and murder in 1920. Many people here and around the world believe they were convicted for being foreigners and radicals rather than on the evidence, and there are protests everywhere; the governor has appointed a committee to review the case. Feelings against immigrants run high: a 1924 law sharply cut immigration from southern and eastern Europe and banned it from Asia, and the Ku Klux Klan marched down Pennsylvania Avenue in Washington two summers ago.',
      next: 'The governor refused clemency, and Sacco and Vanzetti were executed on August 23, 1927, setting off protests around the world. Historians still debate whether Sacco was guilty, but most agree the trial was unfair and shaped by prejudice against immigrants and radicals; in 1977 Massachusetts Governor Michael Dukakis proclaimed that they had not been treated justly. The 1924 quotas lasted until the Immigration and Nationality Act of 1965 ended the national-origins system, after which immigration from Asia, Latin America and Africa grew.',
    },
    {
      id: 'prohibition',
      title: 'Prohibition',
      then: 'Selling liquor has been against the law since 1920, but in the cities speakeasies are everywhere and bootleggers are getting rich. Gangsters like Al Capone in Chicago fight over the trade, sometimes with machine guns, and pay off police and politicians. Some people say Prohibition has cut down drunkenness and saved families; others say it has made a joke of the law.',
      next: 'Prohibition ended in 1933, when the 21st Amendment repealed it: the only time a constitutional amendment has been repealed. It did reduce drinking, but it fed organized crime and corruption, and the Depression made the lost tax money and jobs hard to ignore. Al Capone was finally convicted in 1931, for tax evasion. Some states and many counties stayed dry for decades afterward.',
    },
    {
      id: 'women',
      title: 'Women after the vote',
      then: "Women have had the vote nationwide since 1920, though in the South Black women, like Black men, are mostly kept from voting. More young women work outside the home, as typists, telephone operators and salesgirls, and flappers bob their hair, wear shorter skirts and go out dancing, to their elders' horror. Most women are still expected to quit their jobs when they marry, and a woman usually earns far less than a man for the same work.",
      next: "The Equal Rights Amendment, first introduced in Congress in 1923, didn't pass Congress until 1972 and then fell short of ratification by its 1982 deadline. In the Depression of the 1930s many employers fired married women first. Women's work in World War II and the women's movement of the 1960s and 70s brought bigger changes: the Equal Pay Act of 1963, the Civil Rights Act of 1964's ban on sex discrimination in jobs, and Title IX in 1972. The Voting Rights Act of 1965 finally protected Black women's and men's right to vote in the South.",
    },
    {
      id: 'stocks',
      title: 'The stock boom',
      then: 'The stock market has climbed for years, and ordinary people, clerks, shopkeepers, even elevator boys, are buying shares "on margin", putting down maybe 10 or 20 percent and borrowing the rest. Everybody knows a story about someone who got rich. Not everyone is doing well, though: farmers have been struggling ever since crop prices fell after the war.',
      next: 'The market kept rising for two more years, then crashed in October 1929. By 1932 stocks had lost almost 90 percent of their value, thousands of banks had failed, and by 1933 about a quarter of American workers were unemployed: the Great Depression. Franklin Roosevelt\'s New Deal followed, bringing insured bank deposits (the FDIC), the Securities and Exchange Commission, limits on borrowing to buy stocks, and Social Security.',
    },
  ],
  '1950s': [
    {
      id: 'boycott',
      title: 'The bus boycott',
      then: "Since December, nearly all of Montgomery, Alabama's Black residents have refused to ride the city's segregated buses, after Rosa Parks was arrested for not giving up her seat to a white man. They walk, or ride in a carpool system run by the Montgomery Improvement Association, led by a young minister, Martin Luther King Jr. King's house was bombed in January, and in February he and dozens of others were indicted under an old anti-boycott law. In June a federal court ruled bus segregation unconstitutional, but the city appealed, so the buses are still segregated.",
      next: "In November 1956 the U.S. Supreme Court upheld the ruling, and on December 21 Montgomery's buses were integrated after 381 days of boycott. The boycott made Martin Luther King Jr. a national leader and showed the power of mass, nonviolent protest, which spread through the sit-ins, Freedom Rides and marches of the 1960s. Those led to the Civil Rights Act of 1964, which outlawed segregation in public places, and the Voting Rights Act of 1965. Rosa Parks became a lasting symbol of the movement; when she died in 2005, she lay in honor in the U.S. Capitol.",
    },
    {
      id: 'cold-war',
      title: 'The Cold War',
      then: 'The United States and the Soviet Union are locked in a Cold War, testing ever bigger hydrogen bombs. Schoolkids practice duck-and-cover drills, some families build fallout shelters, and people worry about Communist spies; Senator Joe McCarthy\'s hunt for Reds was popular until the Senate condemned him in 1954. In February the Soviet leader, Nikita Khrushchev, denounced Stalin in a secret speech, which the State Department made public in June.',
      next: "In October 1957 the Soviets launched Sputnik, the first satellite, which started the space race and led to NASA. The Cold War's most dangerous moment was the Cuban Missile Crisis of 1962. It also drew the United States into the Vietnam War and an arms race that left both sides with tens of thousands of nuclear weapons. It ended without the war everyone feared: the Berlin Wall came down in 1989, and the Soviet Union broke apart in 1991.",
    },
    {
      id: 'rock-and-roll',
      title: 'Rock and roll',
      then: "Rock and roll is new, and teenagers, with more spending money than any generation before them, love it; plenty of parents, preachers and politicians call it noise or worse, and some radio stations won't play it. It grew out of rhythm and blues by Black artists and country music, and Black and white kids are buying the same records and sometimes dancing at the same shows, which Southern segregationists hate. White singers often record \"cover\" versions of Black artists' songs and sell more copies than the originals.",
      next: "Rock and roll became the music of a generation and helped turn teenagers into a market of their own. Elvis's first appearance on The Ed Sullivan Show, that September, drew around 60 million viewers. The British Invasion of the 1960s grew out of these records. Black pioneers who were often covered and underpaid, like Little Richard, Chuck Berry and Fats Domino, were later honored as founders of rock; all three were in the first group inducted into the Rock and Roll Hall of Fame, in 1986. The shared music was one small crack in the wall of segregation.",
    },
    {
      id: 'suburbs',
      title: 'The suburbs',
      then: "Times are good for many families: wages are up, GI Bill loans help veterans buy houses in new suburbs like the Levittowns, and almost everyone wants a car, a TV and a lawn. The new highway law President Eisenhower signed in June will build 41,000 miles of interstate highways. But many new developments won't sell to Black families, and banks often won't lend in neighborhoods where Black families live.",
      next: 'The interstates and suburbs reshaped the country: by 1970 more Americans lived in suburbs than in central cities, while many city centers lost people, jobs and tax money. Housing discrimination was outlawed by the Fair Housing Act of 1968, but its effects lasted: because a home is how most families build wealth, being shut out of the postwar boom is one reason the typical white family today has several times the wealth of the typical Black family. Some highways were routed straight through Black neighborhoods, splitting them apart.',
    },
    {
      id: 'polio',
      title: 'Polio',
      then: "Every summer parents dread polio, which can paralyze children; pools and movie theaters sometimes close during outbreaks, and some patients can only breathe inside an iron lung. Last year Dr. Jonas Salk's vaccine was declared safe and effective, and kids are lining up for shots, though a bad batch from one laboratory last spring gave some children polio and frightened a lot of parents.",
      next: "U.S. polio cases fell by about 90 percent within a few years of the vaccine, and kept falling. Albert Sabin's oral vaccine, given on a sugar cube, came into wide use in the early 1960s. The last polio case caught in the wild in the United States was in 1979, and a global campaign since 1988 has cut cases worldwide by more than 99 percent. The Cutter incident led to much stricter federal oversight of vaccine makers. Salk never patented his vaccine.",
    },
  ],
  '1960s': [
    {
      id: 'moon',
      title: 'The Moon landing',
      then: 'On July 20 Neil Armstrong and Buzz Aldrin landed on the Moon, beating the Soviets there eight years after President Kennedy set the goal, and hundreds of millions of people around the world watched on TV. Not everyone is cheering: civil rights leaders protested at the launch, saying the billions would be better spent on hunger and poverty at home.',
      next: 'Five more Apollo missions landed between 1969 and 1972, and twelve men walked on the Moon in all; Apollo 13, in 1970, nearly ended in disaster. Rivalry turned to cooperation: an American and a Soviet spacecraft docked in orbit in 1975, and astronauts and cosmonauts have lived together on the International Space Station since 2000. The space program sped up computers, satellites and much of modern technology. NASA\'s Artemis program aims to send astronauts back to the Moon.',
    },
    {
      id: 'vietnam',
      title: 'Vietnam and the draft',
      then: 'More than half a million American troops are in Vietnam and more than 35,000 Americans have died there; the fighting is on TV every night. Young men can be drafted from 18 to 26, but college students can get deferments, so working-class and poor young men are drafted in greater numbers. Protests are growing on campuses. President Nixon says he has a plan to end the war, and in June he announced that the first 25,000 troops would come home.',
      next: 'The draft lottery began in December 1969. American troops kept fighting until a peace agreement in January 1973; in all about 58,000 Americans died, along with more than a million Vietnamese and many Cambodians and Laotians. Saigon fell to North Vietnam in April 1975. The draft ended in 1973, and the U.S. has had an all-volunteer military since. The war left deep distrust of government; returning veterans often got a cold welcome, and the Vietnam Veterans Memorial in Washington, dedicated in 1982, became a place of healing.',
    },
    {
      id: 'civil-rights',
      title: 'Civil rights',
      then: "The Civil Rights Act of 1964 and the Voting Rights Act of 1965 outlawed segregation in public places and protected the right to vote, and Black Southerners are registering and winning elections in numbers not seen in generations. But Martin Luther King Jr. was assassinated in April last year, riots broke out in more than a hundred cities, and many young activists now talk about Black Power. Fifteen years after Brown v. Board of Education, schools across much of the South are still segregated.",
      next: 'In October 1969 the Supreme Court ordered Southern school districts to desegregate at once, and within a few years the South had the most integrated schools in the country, though many have drifted apart again since. Busing to integrate schools set off bitter fights in the 1970s, in the North too. Black elected officials, a few hundred before the Voting Rights Act, numbered in the thousands by the mid-1970s, and in 2008 Barack Obama was elected the first Black president. Martin Luther King Jr. Day became a federal holiday, first observed in 1986.',
    },
    {
      id: 'counterculture',
      title: 'The counterculture',
      then: "Young people are growing their hair long and questioning the war, the draft, religion and their parents' rules; some drop out to live in communes. Rock music is louder and more political, marijuana and LSD are spreading, and the \"generation gap\" is in every newspaper. A big rock festival is planned for mid-August in upstate New York. Many older Americans are fed up with all of it.",
      next: 'The Woodstock festival that August drew about 400,000 people and became a symbol of the era, while the Manson murders that same month and the violence at the Altamont concert in December darkened the mood. The counterculture faded in the 1970s, but much of it went mainstream: casual clothes and long hair, rock as everybody\'s music, natural foods, and an environmental movement that brought the first Earth Day and the Environmental Protection Agency in 1970. The divide between the counterculture and what Nixon called "the great silent majority" in a speech that November shaped American politics for decades.',
    },
    {
      id: 'women',
      title: "Women's liberation",
      then: "\"Women's liberation\" is a new phrase. The birth control pill, approved in 1960, is changing lives, and the National Organization for Women, founded in 1966, is pushing for equal pay and an Equal Rights Amendment; last September feminists protested the Miss America pageant. Help-wanted ads are still split into \"Men\" and \"Women\", many banks won't give a married woman credit without her husband's signature, and several of the best-known colleges haven't admitted women at all, though Yale and Princeton will start this fall.",
      next: "Congress passed the Equal Rights Amendment in 1972, but it fell short of ratification by its 1982 deadline. Title IX (1972) banned sex discrimination in schools that get federal money and transformed girls' and women's sports; the Equal Credit Opportunity Act of 1974 let women get credit in their own names; and in 1973 the Supreme Court's Roe v. Wade decision made abortion legal nationwide, until the Court overturned it in 2022. Women went from under ten percent of law and medical students to more than half.",
    },
  ],
  '1970s': [
    {
      id: 'blackout',
      title: 'The blackout',
      then: "On July 13 lightning knocked out New York City's power for about a day. In the dark, looting and arson hit poor neighborhoods like Bushwick and the South Bronx, more than a thousand fires were set, and thousands of people were arrested. It comes two years after the city nearly went bankrupt and cut police, firefighters, teachers and garbage pickup. Some say it proves the city is falling apart; others say it's what poverty and neglect look like.",
      next: "The blackout led to new safeguards for the power grid, though a far bigger blackout hit the Northeast in 2003. New York slowly recovered: its finances were rebuilt, burned-out blocks of the South Bronx were rebuilt with new housing from the 1980s on, and crime fell sharply in the 1990s. Out of those same neighborhoods came hip hop, born at Bronx block parties in the 1970s, which grew into one of the most popular kinds of music in the world.",
    },
    {
      id: 'energy',
      title: 'The energy crisis',
      then: 'Ever since the Arab oil embargo of 1973 sent prices soaring and put people in long lines at the pump, energy is on everyone\'s mind. The speed limit was cut to 55 to save fuel. In April President Carter called the energy crisis "the moral equivalent of war" and asked Americans to conserve, from turning down the thermostat to driving less. Prices keep climbing: inflation is around six or seven percent, and so is unemployment.',
      next: 'A second oil shock in 1979 brought the gas lines back, and inflation topped 13 percent. Congress created the Department of Energy in August 1977, carmakers moved to smaller, more efficient cars (and Japanese imports boomed), and government research into solar and wind power took off. Carter put solar panels on the White House in 1979; they came down in 1986. Inflation was finally beaten in the early 1980s with very high interest rates and a painful recession.',
    },
    {
      id: 'after-vietnam',
      title: 'After Vietnam',
      then: "The last Americans left Saigon two years ago as North Vietnam took the city, and more than 100,000 Vietnamese refugees have been resettled in the United States, some to a chilly welcome. Many veterans feel forgotten. In January President Carter pardoned the men who dodged the draft, which made some veterans furious. Trust in government is low after the war and Watergate, which forced President Nixon to resign in 1974.",
      next: 'From 1978, hundreds of thousands of "boat people" fled Vietnam by sea, and over the next two decades the U.S. took in more than a million refugees from Vietnam, Cambodia and Laos, who built communities like Little Saigon in California. Veterans organized for recognition: post-traumatic stress disorder became an official diagnosis in 1980, Congress recognized illnesses from the herbicide Agent Orange in 1991, and the Vietnam Veterans Memorial was dedicated in 1982. The U.S. and Vietnam restored diplomatic relations in 1995 and are now major trading partners.',
    },
    {
      id: 'era',
      title: 'The ERA fight',
      then: "Congress passed the Equal Rights Amendment in 1972, and 35 of the 38 states needed have ratified it, but Phyllis Schlafly's STOP ERA campaign says it would hurt housewives and send women to war, and the push has stalled. More women are working and going to college, Title IX is opening school sports to girls, and the Supreme Court legalized abortion in 1973. Billie Jean King beat Bobby Riggs in the \"Battle of the Sexes\" in 1973.",
      next: "Congress extended the ERA's deadline to 1982, but no more states ratified it in time, and it fell three short. Women's lives changed fast anyway: women have outnumbered men in college since the late 1970s, girls' sports grew enormously under Title IX, Sandra Day O'Connor became the first woman on the Supreme Court in 1981, and Sally Ride the first American woman in space in 1983. The fights over the ERA and abortion helped bring religious conservatives into politics, part of the realignment that elected Ronald Reagan in 1980.",
    },
    {
      id: 'computers',
      title: 'Home computers',
      then: 'Computers used to fill whole rooms and belong to governments and big companies, but hobbyists now build small ones from kits like the Altair, and this year you can buy ready-made ones like the Apple II. Most people can\'t imagine why anyone would want a computer at home, and some worry that computers and automation will take away jobs.',
      next: 'Personal computers spread fast: the IBM PC arrived in 1981 and the Macintosh in 1984. The Internet, which began as a government research network in 1969, reached the public through the World Wide Web in the 1990s, and smartphones put a computer far more powerful than the Apple II in most people\'s pockets. Computers changed nearly every kind of work, creating new jobs and wiping out others, much as people worried they would.',
    },
  ],
  '1980s': [
    {
      id: 'steel',
      title: 'The mills closing',
      then: "Across the industrial Midwest and Pennsylvania, steel mills and factories are closing; the steel industry alone has lost hundreds of thousands of jobs since the late seventies, and whole towns are hollowing out. Companies blame foreign competition and old plants, workers blame companies that stopped investing, and some blame the unions. Meanwhile Wall Street is booming and young professionals are doing great.",
      next: "Most of the big mills never reopened. Pittsburgh lost most of its steel jobs but reinvented itself around hospitals, universities and technology, while many smaller mill towns kept shrinking. Manufacturing jobs kept disappearing as factories automated and moved where labor was cheaper, and the anger in these \"Rust Belt\" towns became a major force in American politics. Union membership fell from about one in five workers in the early 1980s to about one in ten today.",
    },
    {
      id: 'aids',
      title: 'AIDS',
      then: "A new disease called AIDS has killed thousands of Americans since doctors first reported it in 1981, many of them young gay men, along with drug users who share needles, people with hemophilia and people who got blood transfusions. A blood test for the virus came out this spring. There's no cure, fear and rumors are everywhere, and many people blame or shun the sick: in Indiana a 13-year-old boy with AIDS, Ryan White, is being kept out of school. In late July word broke that the movie star Rock Hudson has AIDS.",
      next: "Rock Hudson died that October, and his death pushed AIDS into the open. President Reagan didn't give a major speech about AIDS until 1987. By 1995 it was the leading cause of death for Americans aged 25 to 44. Activists, especially ACT UP, forced faster drug approvals, and combination treatments in 1996 turned HIV from a death sentence into a manageable condition for people who can get treatment. Ryan White became a national voice against fear and prejudice before he died in 1990, and the federal program that pays for AIDS care bears his name. Worldwide, AIDS has killed more than 40 million people.",
    },
    {
      id: 'nuclear',
      title: 'Nuclear fears',
      then: 'President Reagan has called the Soviet Union an "evil empire", built up the military and wants a "Star Wars" missile shield in space. Many people fear nuclear war: the TV movie The Day After scared the country two years ago, and nuclear freeze protests have drawn huge crowds. The new Soviet leader, Mikhail Gorbachev, is younger than the old guard, and he and Reagan have agreed to meet in Geneva in November.',
      next: "Reagan and Gorbachev met in Geneva that November and kept talking; in 1987 they signed a treaty that eliminated a whole class of nuclear missiles. Gorbachev's reforms opened up the Soviet Union, and in 1989 the Berlin Wall fell and Eastern Europe threw off Communist rule. In 1991 the Soviet Union broke apart, ending the Cold War. The space missile shield was never built as imagined, and the world's nuclear arsenals have shrunk by more than 80 percent since their peak in the mid-1980s.",
    },
    {
      id: 'famine',
      title: 'Live Aid and Ethiopia',
      then: 'Last fall TV news showed a terrible famine in Ethiopia, and musicians answered with Band Aid\'s "Do They Know It\'s Christmas?", "We Are the World", and this month\'s Live Aid concerts, watched by more than a billion people around the world. Some say the money will feed millions; others worry it will end up helping Ethiopia\'s military government, which is fighting a civil war.',
      next: "The famine killed hundreds of thousands of people, perhaps as many as a million, and historians now see it as caused as much by the government's war and policies as by drought. Live Aid raised more than $120 million and set the pattern for the benefit concerts and charity singles that followed many later disasters, and the argument over whether aid helps people or props up bad governments goes on. Ethiopia's military government fell in 1991.",
    },
    {
      id: 'apartheid',
      title: 'Apartheid',
      then: "South Africa's white minority government keeps Black South Africans segregated and without a vote under apartheid, and Nelson Mandela has been in prison for more than twenty years. Protests are spreading: college students are demanding that their schools sell their stock in companies that do business there, and people are getting arrested outside the South African embassy in Washington. On July 20 South Africa declared a state of emergency.",
      next: "Under pressure from protests and sanctions, which Congress passed over President Reagan's veto in 1986, South Africa's government began to give way. Mandela was freed in 1990 after 27 years in prison, and in 1994 South Africa held its first election open to people of all races and elected him president. The anti-apartheid movement became a model for the boycott and divestment campaigns that followed.",
    },
  ],
  '1990s': [
    {
      id: 'internet',
      title: 'The Internet',
      then: 'Millions of people are going online for the first time, mostly through AOL and dial-up modems, and the World Wide Web is exploding with home pages and online stores. Netscape, Yahoo! and Amazon are the hot new companies. In February a new law, the Communications Decency Act, tried to ban indecent material online, but a federal court blocked it in June. Some say the Web will change everything; others say it\'s a fad for nerds.',
      next: "The Supreme Court struck down the law's indecency rules in 1997, but one part, Section 230, which protects websites from being sued over what their users post, survived and shaped the Internet that followed. Google was founded in 1998, the dot-com bubble burst in 2000 and wiped out many startups, and Amazon grew into one of the world's biggest companies. Smartphones (the iPhone came out in 2007) and social media put the Internet in everyone's pocket; today most of the world's people are online.",
    },
    {
      id: 'aids',
      title: 'AIDS and the new drugs',
      then: "AIDS is now the leading cause of death for Americans aged 25 to 44, and almost everyone knows the red ribbon, the AIDS Memorial Quilt and Magic Johnson's 1991 announcement that he has HIV. This month, at a world AIDS conference in Vancouver, researchers reported that combining new drugs called protease inhibitors with older ones like AZT can drive the virus way down. People are cautiously hopeful for the first time in years, but the pills are expensive and hard to take.",
      next: "The combination treatments worked: U.S. AIDS deaths fell by nearly half in 1997, and HIV became a manageable long-term condition for people who can get treatment. Later came a daily pill that prevents infection (PrEP, approved in 2012), and the finding that people whose treatment keeps the virus undetectable don't pass it on. Programs like PEPFAR, started in 2003, brought treatment to millions in Africa and elsewhere. There is still no vaccine, and no cure for most people.",
    },
    {
      id: 'justice',
      title: 'Policing and justice',
      then: "In 1991 a bystander's home video showed Los Angeles police officers beating a Black motorist, Rodney King, and when the officers were acquitted in 1992, Los Angeles erupted in riots that left more than 50 people dead. Last October the verdict in O.J. Simpson's murder trial split the country, largely along racial lines. Crime is a top worry: the 1994 crime bill paid for more police and prisons, and \"three strikes\" laws are popular in many states.",
      next: 'Crime fell steeply from the early 1990s, for reasons experts still debate, but the prison population kept growing until about 2008, giving the U.S. one of the highest incarceration rates in the world, with Black Americans imprisoned at several times the rate of white Americans. Phone cameras made videos like the Rodney King tape common, and the murder of George Floyd by a Minneapolis police officer in 2020, filmed by a bystander, set off some of the largest protests in American history. The debate over policing, prisons and race continues.',
    },
    {
      id: 'terror',
      title: 'Bombings',
      then: 'Last April a truck bomb destroyed the federal building in Oklahoma City, killing 168 people, including 19 children. The man charged, Timothy McVeigh, is an Army veteran who hated the federal government, and the news is full of stories about armed militia groups. The World Trade Center in New York was bombed in 1993. This month TWA Flight 800 blew up off Long Island, and nobody knows yet whether it was a bomb. Security at the Atlanta Olympics is tight.',
      next: "On July 27 a pipe bomb exploded in Atlanta's Centennial Olympic Park, killing one woman and injuring more than a hundred; a cameraman rushing to the scene died of a heart attack. The security guard who spotted it, Richard Jewell, was wrongly treated as the prime suspect; the real bomber, Eric Rudolph, was caught in 2003. TWA 800 turned out to be an accident, a fuel tank explosion. McVeigh was executed in 2001. Three months later, on September 11, 2001, al-Qaeda terrorists hijacked four airliners and killed nearly 3,000 people, which led to the war in Afghanistan, set the stage for the invasion of Iraq in 2003, and brought the airport security we know today.",
    },
    {
      id: 'climate',
      title: 'Global warming',
      then: 'Scientists warn that the planet is warming because of the carbon dioxide from burning coal, oil and gas; last December the UN\'s climate panel said for the first time that the evidence suggests a human influence on the climate. Most people see it as a faraway worry, and some politicians and oil companies say the science isn\'t settled. Recycling, saving the rainforest and the ozone hole are the big environmental causes.',
      next: 'In 1997 nations signed the Kyoto Protocol to cut emissions, though the U.S. never ratified it. Emissions kept rising for decades and the warming scientists predicted arrived: recent years have been the hottest on record, with more intense heat waves, wildfires and floods. In the 2015 Paris Agreement nearly every country pledged to cut emissions, and solar and wind power have become cheap and are growing fast. The ozone layer is healing, thanks to the 1987 Montreal Protocol, which phased out the chemicals damaging it.',
    },
  ],
};

export function findTopic(eraId: string, topicId: string): LessonTopic | undefined {
  return ERA_TOPICS[eraId]?.find((topic) => topic.id === topicId);
}
