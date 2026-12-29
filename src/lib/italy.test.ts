// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inItaly } from './italy.js';

const IT: [string, number, number][] = [
    ['Bozen', 46.4983, 11.3548], ['Meran', 46.6713, 11.1594], ['Verona', 45.4384, 10.9916], ['Como', 45.8081, 9.0852],
    ['Aosta', 45.7376, 7.3172], ['Triest', 45.6495, 13.7768], ['Gorizia', 45.9409, 13.6217], ['Venedig', 45.4408, 12.3155],
    ['Bologna', 44.4949, 11.3426], ['Florenz', 43.7696, 11.2558], ['Pisa', 43.7228, 10.4017], ['Genua', 44.4056, 8.9463],
    ['Ventimiglia', 43.7907, 7.6083], ['Rom', 41.9028, 12.4964], ['Neapel', 40.8518, 14.2681], ['Bari', 41.1171, 16.8719],
    ['Lecce', 40.3515, 18.1750], ['Reggio Calabria', 38.1113, 15.6473], ['Palermo', 38.1157, 13.3615],
    ['Catania', 37.5079, 15.0830], ['Cagliari', 39.2238, 9.1217], ['Olbia', 40.9234, 9.4964], ['Livigno', 46.5386, 10.1357],
    ['Tirano', 46.2160, 10.1690], ['Sterzing', 46.8936, 11.4296],
];
const NOT_IT: [string, number, number][] = [
    ['Ulm', 48.4011, 9.9876], ['Innsbruck', 47.2692, 11.4041], ['Lienz', 46.8289, 12.7690], ['Lugano', 46.0037, 8.9511],
    ['Locarno', 46.1670, 8.7943], ['St. Moritz', 46.4908, 9.8355], ['Poschiavo', 46.3244, 10.0591], ['Nizza', 43.7102, 7.2620],
    ['Monaco', 43.7384, 7.4246], ['Ljubljana', 46.0569, 14.5058], ['Koper', 45.5481, 13.7302], ['Ajaccio', 41.9192, 8.7386],
    ['Bastia', 42.6977, 9.4508], ['Valletta', 35.8989, 14.5146], ['Rovinj', 45.0812, 13.6387], ['Zürich', 47.3769, 8.5417],
    ['Chamonix', 45.9237, 6.8694], ['Tunis', 36.8065, 10.1815],
];

test('places in Italy are recognised, including islands and the border regions', () => {
    for (const [name, lat, lon] of IT) assert.equal(inItaly(lat, lon), true, name);
});

test('places just across the border are not Italy', () => {
    for (const [name, lat, lon] of NOT_IT) assert.equal(inItaly(lat, lon), false, name);
});
