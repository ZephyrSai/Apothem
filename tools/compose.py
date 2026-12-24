#!/usr/bin/env python3
# Writes src/songs.inc from the tunes below: python3 tools/compose.py
# A song is a hook, a chorus over the same chords, and a riff for the second lead. From those it builds four eight-bar parts:
#   1 the hook   2 the chorus   3 the riff, with long chorus notes under it   4 chorus and hook together
# Both tunes fit the same chords, which is what makes part 4 work. Every part ends with a run up into whatever comes next.
import os, re, sys
DEG = 'PQRSTUV123456789abcde'                       # low sixth octave below ... two octaves up
def up(s, n): return DEG[max(0, min(len(DEG) - 1, DEG.index(s) + n))]
def bars(t):
    b = t.replace(' ', '').split('|'); return b
def cells(b): return len(re.sub(r'[#/]', '', b))
def pickup(last, first):                              # keep the first half of the bar, then climb four steps into the next note
    head, n = '', 0
    for c in last:
        if c not in '#/':
            if n == 8: break
            n += 1
        head += c
    f = next(c for c in first if c in DEG); return head + ''.join(up(f, k) + '-' for k in (-4, -3, -2, -1))
def phrase(t, nxt): b = bars(t); return '|'.join(b + b[:3] + [pickup(b[3], nxt)])
def long(t):                                        # the chorus with only its two strongest notes a bar
    out = []
    for b in bars(t):
        n = [c for c in re.sub(r'[#/]', '', b)]; first = next((c for c in n if c in DEG), '.'); last = next((c for c in n[8:] if c in DEG), None); out.append(first + '-------' + ((last + '-------') if last and last != first else '--------'))
    return '|'.join(out)
S = []
def song(id, head, chords, drums, bass, arp, hook, chorus, riff, bass2=None, arp2=None, drums2=''): S.append((id, head, chords, drums, bass, arp, hook, chorus, riff, bass2 or bass, arp2 or arp, drums2))
HOUSE = 'K x...x...x...x...\nT ....X.......X...\nH ..xx..xx..xx..xx\nO ..x...x...x...x.'; FUNK = 'K x..x..x.x...x...\nS ....X..o....X..o\nH x.xxx.xxx.xxx.xx\nO ..x.......x.....'; ELEC = 'K x..x..x.x..x..x.\nT ....X.......X...\nH x.x.x.x.x.x.x.xx'
ROCK = 'K x.x...x.x.x...x.\nS ....X.......X...\nH x.x.x.x.x.x.x.x.\nO ..............x.'; DNB = 'K x.........x.....\nS ....X..o.o..X..o\nH x.x.x.x.x.x.x.xx\nO ......x.........'; HARD = 'K x...x...x...x.x.\nT ....X.......X...\nO ..x...x...x...x.\nH x.xxx.xxx.xxx.xx'
TRAP = 'K x.....x...x.....\nT ........X.......\nH x.x.x.xxx.x.xxxx\nP ....5.....7...3.'; BOUNCE = 'K x...x...x...x...\nS ....X.......X..o\nH x.x.x.x.x.x.x.x.\nO ..x...x...x...x.'; DISCO = 'K x...x...x...x...\nT ....X.......X...\nH x.xxx.xxx.xxx.xx\nO ..x...x...x...x.'
OFF = '..1...1...1...1.'; OCT = '1.8.1.8.1.8.1.8.'; ROLL = '.111.111.111.111'; EIGHT = '1.1.1.1.1.1.1.1.'; TRES = '1--1--1-1--1--8-'; WALK = '1.1.8.1.5.1.8.7.'; HELD = '1---------1-5-8-'; GALLOP = '1.111.111.111.11'; SLAP = '1..1.8..1..1.8.7'
STAB = 'x..x..x...x..x..'; UPS = '..x...x...x...x.'; ARP = '1.3.2.3.4.3.2.3.'; RUN = '1324132413241324'; PUMP = 'x-..x-..x-..x-..'; FAST = '1.2.3.4.5.4.3.2.'

song('aperture', 'root=62 scale=minor swing=.10 kit=house bass=slap lead=p25 alt=super keys=stab pad=warm duck=.55 echo=3 room=.14', '1637', FUNK, SLAP, STAB,
    '1.1-3-1.5--4-3-.|1.1-3-1.6--5-3-.|3.3-5-3.7--5-4-.|4.4-5-4.2--V-...', 'a--9--8-5-------|a--9--8-6---5---|a--9--8-7-----9-|9--8--7-9---b---', '8.5.8.a..a.9.8.5|8.6.8.a..a.9.8.6|a.7.a.c..c.b.a.7|9.7.9.b..b.a.9.7', OCT)
song('prism', 'root=65 scale=major seven=1 kit=house bass=org lead=super alt=p50 keys=stab pad=off duck=.65 echo=3 room=.18', '4536', HOUSE, OFF, STAB,
    '6-6.5-6-8---6-5-|7-7.5-7-9---7-5-|7-7.5-3-5---7-8-|a-9-8-6-8-------', '8--9--a-a---9-8-|9--a--b-b---a-9-|b--a--7-a---9-7-|8-----6-8-9-a---', 'a.a.8.a..a.8.6.8|b.b.9.b..b.9.7.9|b.b.7.b..b.a.7.5|a.a.8.a..8.6.5.6', OCT)
song('caustic', 'root=69 scale=minor swing=.06 kit=trap bass=sub lead=pluck alt=flute keys=mar pad=choir duck=.5 echo=3 room=.24', '6713', 'K x..x..x...x..x..\nT ....X.......X...\nH x.x.x.x.x.x.x.xx\nP 5.....7...5.3...', '1-----..1-..5-..', '..x..x....x..x..',
    '3--5--6-5-3-1-3-|4--5--7-5-4-2-4-|5--7--8-7-5-3-5-|7-----5-3-4-5---', '8-----a-8-6-5-6-|9-----b-9-7-5-7-|c-----a-8-7-5-7-|a---9-8-7-------', '6.8.a.6.8.a.6.8.|7.9.b.7.9.b.7.9.|8.a.c.8.a.c.8.a.|c.a.7.c.a.7.5.7.', TRES)
song('parallax', 'root=64 scale=minor kit=hard bass=wob lead=sync alt=p12 keys=gtr pad=off duck=.55 echo=3 room=.12 wob=2', '1167', ELEC, '1--.1-.1..8-7-5.', 'x-..x-......x-..',
    '1.11.3.1.4.1.3.1|1.11.3.1.5.4.3.V|1.11.3.1.4.1.3.1|2.22.4.2.7.5.4.2', '5-----8-7---5---|3-----4-5-------|6-----8-a---8---|9---b---9---7---', '8..8..7..7..5.4.|5..5..4..4..3.1.|8..8..a..a..8.6.|9..9..7..7..9.b.', GALLOP)
song('shutter', 'root=67 scale=phrygian swing=.16 kit=house bass=fm lead=p12 alt=vox keys=ep pad=off duck=.5 echo=3 room=.2 seven=1', '1217', HOUSE + '\nP ...5..7....3.5..', '1..1..8...1.7.8.', '...x..x....x..x.',
    '1.1.2.1...1.2.5.|4.4.2.4...4.2.1.|1.1.2.1...1.2.5.|7.5.4.2.4.2.1...', '8---9-8---5---..|6---8-6---4---..|8---9-8---c---..|b---9---7---5---', '5...5.4...4.2.1.|6...6.4...4.2.4.|5...5.8...8.9.8.|7...7.9...b.9.7.', ROLL)
song('gyre', 'root=66 scale=harmonic kit=house bass=saw lead=acid alt=glass keys=pluck pad=choir duck=.6 echo=3 room=.2', '1645', HARD, ROLL, ARP,
    '5-45-3-.5-45-1-.|6-56-3-.6-56-1-.|8-78-6-.8-78-4-.|9-89-7-.b-a-9-7-', 'c---a---8-9-a-8-|d---a---8-9-a-8-|b---8---6-8-9-b-|c--b--9-7-------', '8.9.a.8.9.a.b.a.|8.9.a.8.6.8.a.8.|b.a.9.b.a.9.8.9.|7.8.9.7.9.b.d.b.', OFF)
song('halation', 'root=66 scale=minor kit=house bass=pulse lead=super alt=pluck keys=pluck pad=warm duck=.75 echo=3 room=.34', '6371', HARD, ROLL, FAST,
    'a-.a-.a-9-a-.8..|a-.a-.a-9-7-.5..|9-.9-.9-8-9-.7..|8-.8-.a-9-8-.5..', 'c-----a-------8-|c-----e-------c-|b-----9-------b-|c---b-a-8-------', '8.a.c.a.8.a.d.a.|7.a.c.a.7.a.c.a.|7.9.b.9.7.9.d.9.|8.a.c.a.8.a.c.e.', OFF)
song('umbra', 'root=61 scale=phrygian kit=trap bass=sub lead=bell alt=vox keys=glass pad=choir duck=.4 echo=3 room=.4', '1612', TRAP, '1-----1---..1-8-', '1...3...2...4...',
    '5--4--5-8-----7-|5--3--1-3-------|5--4--5-8-----9-|8--6--4-2-------', 'c-----b-9---8---|a---8---6-------|c-----b-9---c---|d---b---9-------', '1..1..8.7..5..4.|1..1..6.5..3..1.|1..1..8.7..5..4.|2..2..6.4..2..V.', TRES)
song('singularity', 'root=64 scale=harmonic kit=hard bass=reese lead=hoover alt=sync keys=gtr pad=off duck=.55 echo=2 room=.14', '1565', HARD, ROLL, STAB,
    '8.88.8.9a--9--8-|7.77.7.89--8--7-|6.66.6.8a--9--8-|7.77.9.bc---b-9-', 'c---c-b-c---a---|b---b-a-b---9---|a---a-9-a---d---|c---b---9---7---', '1.531.531.531.53|V.52V.52V.52V.52|U.31U.31U.31U.31|V.42V.42V.52V.72', GALLOP)
song('spectrum', 'root=64 scale=major kit=bit bass=pulse lead=p50 alt=super keys=chip pad=warm duck=.5 echo=3 room=.16', '1564', BOUNCE, OCT, PUMP,
    '5.5.8-5.a-9-8-5-|5.5.7-5.9-8-7-5-|6.6.8-6.a-9-8-6-|8-6-4-6-8---9---', 'c--a--8-c---d-c-|b--9--7-b---c-b-|a--8--6-a---b-a-|8--9--a-b-a-9-8-', '8.a.c.8.a.c.a.9.|7.9.b.7.9.b.9.7.|6.8.a.6.8.a.8.6.|8.6.4.8.6.4.6.8.', TRES)
song('daily', 'root=63 scale=minor seven=1 swing=.10 kit=house bass=fm lead=ep alt=super keys=ep pad=warm duck=.6 echo=3 room=.26', '4736', HOUSE, '1..1..8...5.7.8.', STAB,
    '6-.8-.6-b--a-9-.|4-.7-.4-9--8-7-.|5-.7-.5-a--9-8-.|6-.8-.6-8-------', '8---b---a---8---|9---7-------..7-|7---a---9---7---|8---6-------..5-', 'b.b..b.a..8.a...|9.9..9.b..9.7...|a.a..a.9..7.9...|8.8..8.a..8.6.5.', OCT)
song('babysteps', 'root=67 scale=major kit=bit bass=tri lead=p50 alt=p12 keys=mar pad=off duck=.15 echo=2 room=.08 swing=.08', '1645', BOUNCE, '1...5...1...5.8.', UPS,
    '1---3---5-5-3---|6---5---3-------|4---6---8-8-6---|7---5---2-------', 'a-a-9-8-9---5---|a-a-9-8-6-------|b-b-a-9-8---6---|7-8-9-7-5-------', '5.3.5.3.8...5...|6.3.6.3.8...6...|8.6.8.6.b...8...|9.7.9.7.b.9.7.5.', OCT)
song('pointless', 'root=69 scale=minor kit=house bass=saw lead=p25 alt=super keys=chip pad=warm duck=.6 echo=3 room=.16', '6711', HARD, OCT, PUMP,
    '3.3.3-1-3--5--6-|4.4.4-2-4--5--7-|5.5.5-3-5--7--8-|8-7-5-3-5-------', 'a-----9-8---6---|b-----a-9---7---|c-----b-a---8---|c-d-c-a-8-------', '8.6.3.8.6.3.8.a.|9.7.4.9.7.4.9.b.|a.8.5.a.8.5.a.c.|8.5.3.8.5.3.5.7.', ROLL)
song('flatteringshape', 'root=64 scale=minor kit=rock bass=chug lead=p25 alt=gtr keys=gtr pad=off duck=.2 echo=3 room=.2', '1767', ROCK, EIGHT, PUMP,
    '5-5.5-8---7-5-..|4-4.4-7---5-4-..|3-3.3-6---5-3-..|4-5-4-2-V-------', '8-9-a-----c-----|b-a-9-----7-----|8-9-a-----8-----|9---b---9-------', '8-5-8-5-a-9-8-5-|7-4-7-4-9-8-7-4-|6-3-6-3-8-7-6-3-|7-4-7-9-b-9-7-4-', GALLOP)
song('seconddimension', 'root=62 scale=harmonic swing=.34 kit=disco bass=slap lead=brass alt=reed keys=stab pad=off duck=.4 echo=3 room=.14', '1451', 'K x...x...x...x...\nS ....X.......X..o\nH x.xxx.xxx.xxx.xx\nO ..x...x...x...x.', '1.5.1.5.1.5.8.7.', UPS,
    '1-3-5-.55-3-5-..|4-6-8-.88-6-8-..|9-8-7-.55-7-9-..|8-5-3-5-1---..5.', 'c---c-b-a---8---|b---b-a-8---6---|b---9---7---5-7-|8-9-8-5-8-------', '8.87.5.3.5.87.5.|8.86.4.1.4.86.4.|9.97.5.2.5.97.5.|8.87.5.3.1...5..', WALK)
song('apeirogon', 'root=67 scale=minor kit=break bass=reese lead=super alt=bell keys=glass pad=warm duck=.45 echo=3 room=.34', '6731', DNB, HELD, ARP,
    'a-----8-----9-a-|b-----9-----7-9-|a-----c-----b-a-|8-----5---------', 'c-------a---8---|d-------b---9---|e-------c---a---|c---b---a---8---', '6.8.a.6.8.a.8.a.|7.9.b.7.9.b.9.b.|7.a.c.7.a.c.a.c.|8.a.c.8.a.c.b.a.', TRES)
song('commando', 'root=64 scale=phrygian kit=rock bass=saw lead=brass alt=p25 keys=stab pad=off duck=.4 echo=2 room=.18', '1217', 'K x.x...x.x.x...x.\nS ....X..o..o.X.oo\nH x.x.x.x.x.x.x.x.', GALLOP, STAB,
    '1.111.1.2-1-V-..|2.222.2.4-2-1-..|1.111.1.5-4-2-..|4-2-V-2-1---....', '5-----8-----9-8-|6-----4-----6-8-|5-----8-----9-b-|9---7---4---2---', '8.8.9.8.5.5.4.5.|6.6.8.6.4.4.2.4.|8.8.9.8.c.b.9.8.|7.7.9.7.4.4.2.V.', EIGHT)
song('euclideanpc', 'root=67 scale=harmonic swing=.30 kit=rock bass=org lead=reed alt=p25 keys=stab pad=off duck=.25 echo=3 room=.16', '1551', BOUNCE, '1...5...1...5.7.', UPS,
    '5-#4-5-6-5-3-1-..|5-#4-5-9-8-7-5-..|7-8-9-b-9-8-7-..|8-7-8-5-3-5-1-..', 'a-a.a-9-8---5---|9-9.9-8-7---5---|b-b.b-a-9---7---|8-9-a-c-8-------', '8.5.3.5.8.5.3.5.|7.5.2.5.7.5.2.5.|9.7.5.7.9.7.5.7.|8.5.3.5.a.9.8...', OCT)
song('pi', 'root=65 scale=major kit=hard bass=fm lead=super alt=p25 keys=stab pad=off duck=.5 echo=3 room=.18', '1654', HARD, OFF, STAB,
    '3---1-4-1-5---9-|2---6-5-3-5---8-|9-7-9-3---2---3-|8-4-6-2-6---4-3-', 'a---c---b-a-9---|a---8-------9-a-|b---9---7---9---|a-9-8-6-8-------', '5.8.a.5.8.a.5.8.|6.8.a.6.8.a.6.8.|7.9.b.7.9.b.7.9.|8.b.d.8.b.d.b.a.', ROLL)
song('labyrinth', 'root=62 scale=arabic kit=house bass=saw lead=acid alt=pluck keys=pluck pad=choir duck=.55 echo=3 room=.24', '1212', HARD, ROLL, '1..3..2..4..3.2.',
    '12321-..12321-4-|24642-..24642-1-|54321-..12321-4-|43212-..2-------', '8-9-a---9-8-7-8-|6-8-9---8-6-4-6-|8-9-a---b-c-b-a-|9-a-9-8-9-------', '5.5.6.5.4.5.3.4.|4.4.6.4.3.4.2.3.|5.5.6.5.8.7.6.5.|6.5.4.3.4.3.2.1.', OFF)
song('goldenratio', 'root=63 scale=major seven=1 kit=trap bass=sub lead=super alt=bell keys=super pad=warm duck=.7 echo=3 room=.36', '4561', 'K x..x..x...x.....\nT ....X.......X...\nH x.x.x.xxx.x.xxxx\nO ..............x.', TRES, 'x-.x-.x-..x-.x-.',
    '8-.8..6-8-.a..9-|9-.9..7-9-.b..a-|a-.a..8-a-.c..b-|c---a---8-------', 'd-----c-b---a---|b-----a-9---7---|c-----b-a---8---|a-9-8-5-8-------', '6.8.b.8.6.8.b.8.|7.9.b.9.7.9.b.9.|8.a.d.a.8.a.d.a.|8.a.c.a.8.a.c.e.', '1-----..1-..8-5-')
song('evotutorial', 'root=65 scale=major swing=.08 kit=house bass=pulse lead=p50 alt=mar keys=stab pad=off duck=.5 echo=3 room=.12', '1465', HOUSE, OCT, STAB,
    '1.3.5--6.5.3-1--|1.4.6--8.6.4-1--|3.6.8--9.8.6-3--|7--7--5-2-------', 'a---8-5-a---8-9-|b---8-6-b---a-9-|a---8-6-a---8-9-|9---7-5-7-------', '5.8.5.8.a.8.5.8.|6.8.6.8.b.8.6.8.|6.a.6.a.c.a.6.a.|7.9.7.9.b.9.7.5.', OFF)
song('acceleradiant', 'root=65 scale=minor kit=wave bass=saw lead=sync alt=super keys=pluck pad=warm duck=.5 echo=3 room=.26', '1374', 'K x...x...x...x...\nS ....X.......X...\nH x.x.x.x.x.x.x.x.\nO ..x...x...x...x.', EIGHT, ARP,
    '1---5---4-5-3---|3---7---5-7-5---|2---7---5-4-2---|4---6---8-6-4---', '8-----9-a-----c-|a-----9-7-------|9-----a-b-----d-|b-----a-8-------', '8.5.1.5.8.5.1.5.|7.5.3.5.7.5.3.5.|7.4.2.4.7.4.2.4.|8.6.4.6.8.9.a.b.', ROLL)
song('incongruence', 'root=63 scale=minor kit=break bass=fm lead=p25 alt=bell keys=clav pad=choir duck=.35 echo=3 room=.2', '1746', 'K x..x......x..x..\nS ....X..o.o..X..o\nH x.xxx.xxx.xxx.xx', '1..1..8..1..5-7-', '1..2..3..4..3.2.',
    '5..8..7..5..3-4-|4..7..5..4..2-V-|6..8..b..a..8-6-|5..a..8..6..5-3-', 'c-----------b-a-|b-----------a-9-|d-----------c-b-|a-------8-------', '1.35.35.1.35.358|V.24.24.V.24.247|4.68.68.4.68.68b|3.68.68.3.68.68a', EIGHT)
song('polyhedrug', 'root=65 scale=minor kit=hard bass=wob lead=vox alt=hoover keys=gtr pad=choir duck=.45 echo=3 room=.2 wob=3', '1165', 'K x.....x..x......\nT ........X.......\nH x.x.x.x.x.x.xxxx\nO ....x.......x...', '1-------1---1-1-', 'x-......x-......',
    '1-..1-..3-4-3-1-|1-..1-..5-4-3-1-|1-..1-..6-5-3-1-|5-4-2-V-2-------', '8---c-----b-a-8-|a---c-----e-c-a-|d---c---a---8---|9---b---9---7---', '1.1.8.1.7.1.5.4.|1.1.8.1.7.1.a.8.|6.6.d.6.c.6.a.8.|5.5.c.5.b.5.9.7.', GALLOP)
song('disc-o', 'root=67 scale=minor seven=1 kit=disco bass=slap lead=str alt=p25 keys=clav pad=off duck=.5 echo=3 room=.22', '4516', DISCO, '1.8.1.8.1.8.5.7.', '..x..x....x..x.x',
    '..8.8.9.8-6-4-6-|..9.9.a.9-7-5-7-|..c.c.b.a-8-5-8-|a-9-8-6-8-------', 'b-----------a-8-|b-----------c-b-|a-----------9-8-|a---8---6---5---', '8-8.6-8.b-8.6-8.|9-9.7-9.b-9.7-9.|a-a.8-a.c-a.8-a.|a-8.6-8.a-c.a-8.', SLAP)
song('slither', 'root=64 scale=arabic swing=.06 kit=trap bass=sub lead=reed alt=flute keys=pluck pad=choir duck=.4 echo=3 room=.24', '1217', 'K x..x..x...x..x..\nT ....X.......X...\nH x.x.x.x.x.x.x.xx\nP ..5..7....5..3.5', TRES, '1..3..2..4..3.2.',
    '5---6-5-4-3-2-1-|2---4-3-2-------|5---6-8-6-5-4-5-|4-3-4-2-V-------', '8---9---a-9-8---|9---8---6-------|8---9---a-b-c---|b-a-9-8-7-------', '1.2.3.1.2.3.4.3.|2.3.4.2.3.4.6.4.|5.4.3.5.4.3.2.3.|4.3.2.4.3.2.V.2.', '1-----1-1-..5-..')
song('g-force', 'root=65 scale=minor kit=trap bass=saw lead=sync alt=whistle keys=stab pad=off duck=.45 echo=3 room=.12 wob=4', '1137', ELEC + '\nO ......x.......x.', '1.1...1.1...5.7.', STAB,
    '8.8...7.8...5.7.|8.8...7.8...a.9.|a.a...9.a...7.9.|9.9...8.9.7.5.4.', '5---7---8-----5-|5---7---a-----9-|7---9---a-----c-|b---a---9---7---', '1..1..3.1..1..4.|1..1..3.1..1..5.|3..3..5.3..3..7.|2..2..4.7..5..4.', GALLOP)
song('massacre', 'root=60 scale=minor kit=hard bass=chug lead=sync alt=hoover keys=gtr pad=off duck=.35 echo=2 room=.12', '1675', 'K x.xx..x.x.xx..x.\nS ....X.......X...\nH x.x.x.x.x.x.x.x.', GALLOP, PUMP,
    '1.11.1.3.11.1.4.|1.11.1.6.55.3.1.|2.22.2.4.22.2.5.|5.55.7.5.44.2.V.', '5---8-----7-8---|a---8-----6-8---|9---b-----a-9---|7---9---b---c---', '8-7-5-7-8-7-5-3-|8-6-3-6-8-6-3-1-|9-7-4-7-9-7-4-2-|7-5-2-5-9-7-5-2-', EIGHT)
song('centrifugal', 'root=67 scale=dorian kit=house bass=saw lead=pluck alt=super keys=pluck pad=choir duck=.75 echo=3 room=.34', '1473', HARD, ROLL, RUN,
    '..5-..5-8-7-5-..|..6-..6-8-7-6-..|..7-..7-9-8-7-..|..7-..7-a-9-7-5-', '8-------a-----9-|b-------8-------|9-------b-----a-|7-------5---7---', '5.8.a.5.8.a.5.8.|6.8.b.6.8.b.6.8.|7.9.b.7.9.b.7.9.|7.a.c.7.a.c.a.7.', OFF)
song('reppaws', 'root=67 scale=dorian swing=.20 kit=disco bass=slap lead=p12 alt=vox keys=ep pad=off duck=.45 echo=3 room=.12 seven=1', '1144', FUNK, SLAP, '..x..x....x..x..',
    '5.3.1-..3.5-7-5-|5.3.1-..V.1-----|8.6.4-..6.8-9-8-|8.6.4-..3.4-----', '8-..8-..a-9-8-7-|5-------..5-7-..|b-..b-..a-9-8-9-|8-------..6-8-..', '1.35.1.35.1.3.5.|7.53.7.53.7.5.3.|4.68.4.68.4.6.8.|b.86.b.86.b.9.8.', OCT)
song('arcadia', 'root=67 scale=major kit=bit bass=tri lead=p25 alt=p50 keys=chip pad=off duck=.2 echo=3 room=.06', '1345', BOUNCE, OCT, PUMP,
    '5.8.5.a-.9.8.5..|5.7.5.a-.9.7.5..|6.8.6.b-.a.8.6..|7.8.9.b-..9-7-5-', 'c---c-a-c-----a-|c---c-b-a-------|d---d-c-b-----a-|b-a-9-7-9-------', '8.5.a.5.8.5.a.5.|7.5.a.5.7.5.a.5.|8.6.b.6.8.6.b.6.|9.7.b.7.9.7.d.b.', EIGHT)
song('bipolarity', 'root=64 scale=minor kit=break bass=reese lead=hoover alt=super keys=gtr pad=choir duck=.45 echo=3 room=.2', '1675', DNB, '1-----1---1-8-5-', 'x-....x-........',
    '8--8--7-8-------|8--8--a-9---8---|9--9--8-9-------|9--a--9-7---5---', '5-------c-------|d-------c---a---|b-------9-------|c---b---9---7---', '1.8.1.8.1.7.1.5.|U.6.U.6.U.5.U.3.|V.7.V.7.V.5.V.4.|T.5.T.5.T.7.T.9.', GALLOP)

here = os.path.dirname(os.path.abspath(__file__)); path = os.path.join(here, '../src/songs.inc'); level = {}
if os.path.exists(path):                              # loudness settings are measured by tools/level-songs.mjs, so keep them
    for l in open(path):
        if l.startswith('= '): level[l.split()[1]] = ' '.join(x for x in l.split() if x.startswith(('vol=', 'tune=')))
if '--check' in sys.argv: level = {}
bad = 0; out = ['R"SONGS(', '# Apothem - the songs. One per level, all written for this game. Shared by the Mac and browser versions.', '# Written by tools/compose.py. Change the tunes there; loudness (vol, tune) is measured by tools/level-songs.mjs.', '# = name, then settings. Lines before the first [ apply to the whole song; each [ is an eight-bar part with its chords.', '# K kick  S snare  T clap  H hat  O open hat  P percussion  B bass  A chords or arpeggio  L lead  M second lead  D pad', '# One character is a sixteenth note. 1-9 a-e are scale steps, P-V the octave below, - holds, . rests, / slides, # raises.', '# Bass steps count from the chord. In A, x is the whole chord and 1-8 are single chord notes.', '']
for id, head, ch, drums, bass, arp, hook, chorus, riff, bass2, arp2, _ in S:
    for name, t in (('hook', hook), ('chorus', chorus), ('riff', riff)):
        b = bars(t)
        if len(b) != 4 or any(cells(x) != 16 for x in b): print('WRONG LENGTH', id, name, [cells(x) for x in b]); bad += 1
    for t in (bass, arp, bass2, arp2, *[l[2:] for l in drums.split('\n')]):
        if len(t) != 16: print('WRONG LENGTH', id, t, len(t)); bad += 1
    c = '[ ' + ' '.join(ch); out += [f"= {id} {head} {level.get(id) or 'vol=0.5 tune=1.2'}", drums, 'B ' + bass, 'A ' + arp, c, 'L ' + phrase(hook, chorus), c, 'B ' + bass2, 'L ' + phrase(chorus, riff), c, 'L ' + long(chorus), 'M ' + phrase(riff, chorus), c, 'B ' + bass2, 'L ' + phrase(chorus, hook), 'M ' + phrase(hook, hook), '']
out.append(')SONGS"')
if bad: sys.exit(f'{bad} mistakes, nothing written')
open(path, 'w').write('\n'.join(out) + '\n'); print(len(S), 'songs written')
