/* Shown on the Credits screen. Every CC BY asset in the range is listed here; CREDITS.md holds the full record. */
const by = (name, who, url, licence = 'CC BY 4.0') => ({ name, by: who, licence, url }), sk = id => 'https://sketchfab.com/3d-models/' + id;
export const CREDITS = [
  { title: 'Motion Golf', items: ['A Jakey Snakey Studios game.'] },
  { title: 'Golf', items: [
    by('Golf Bag', 'mikethornley', sk('12113d34eca34f619dfcafaf9ae36a2a')), by('Golf Ball And Tees', 'defaultdigital', sk('45ebf1be366749108eb89730fa40bea0')), by('Golf Club And Ball', 'Yanez-Designs', sk('6ae0871c4cb3436db8ba214fd7707553'))] },
  { title: 'The Range', items: [
    by('Classic Wooden Double Door, Wooden Back Bar Cabinet And Bar Ceiling Light', 'Mark Peters', sk('08c15a2bbac044a5a2154cb096dadd7b')), by('Chesterfield Sofa', 'League Studio', sk('66ba4225efaa4de59d9a9b7086363199')), by('Luxurious Royal Green Sofa', 'klava88', sk('583be14ccd6942b98ddc38b766bbc6c7')),
    by('Standing Lamp', 'berylvanness', sk('1adfc9dce86b4ea9aaf138b1e0e6f343')), by('Ornate Floral Wall Relief', 'eseaytac', sk('c4a2372aa2eb4c13904c8afd58e28e80')), by('1950s Wall Clock', 'AleixoAlonso', sk('9bd21849d1d04837b4a317d1d5ac6a9e')), by('Trophy Cup 001', 'ngohongminh1985', sk('6837514b47324792bcfd9b970f8a7853')),
    by('Potted Palm', 'AllQuad', sk('92f75abd656049608248cf76a8c88136')), by('Monstera Deliciosa', 'Giora', sk('1ab9bf841df04c07b1819be596327629')), by('Pine Tree', 'Wenedi', sk('dc3fbd9205cf4027a4455d1f415e0478')), by('Gravel Rally Tree Pack', 'deni_spa', sk('65da19fc1a4449a988f8dbaf2513ae59')),
    by('Furniture, Bottles, Grass And Evening Sky', 'Poly Haven', 'https://polyhaven.com', 'CC0'), by('Mannequin', 'Quaternius', 'https://quaternius.com', 'CC0'), by('Corner Golfer', 'Microsoft Rocketbox', 'https://github.com/microsoft/Microsoft-Rocketbox', 'MIT'), by('Golf Swing Movement', 'LasquetiSpice', sk('18ffc9b7b0804eb3808006304e82ce3b'))] },
  { title: 'Music And Sound', items: ['Backbay Lounge, Bossa Antigua, Airport Lounge, Lobby Time, George Street Shuffle and Smooth Lovin by Kevin MacLeod (incompetech.com). Licensed under Creative Commons: By Attribution 4.0 License, http://creativecommons.org/licenses/by/4.0/', by('Driving Range Ambience', 'klankbeeld, freesound.org', 'https://freesound.org/people/klankbeeld/sounds/368451/'), 'Other golf, crowd and nature recordings from Freesound, CC0. All recordings were edited.'] },
  { title: 'Swing Reader', items: ['Learned from joint positions tracked in the Penn Action Dataset by Weiyu Zhang, Menglong Zhu and Konstantinos Derpanis: "From Actemes to Action", ICCV 2013. http://dreamdragon.github.io/PennAction/'] },
  { title: 'Lettering', items: ['Limelight and Righteous, SIL Open Font License 1.1.'] },
];
