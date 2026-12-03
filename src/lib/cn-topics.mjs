export const CN_SUBJECT = '3. Computer Networks';
export const CN_TOPIC_ORDER = {
  'year-asc': 'Oldest first',
  'year-desc': 'Newest first',
};

const chapter = (id, title, subtopics) => ({ id, title, subtopics });

export const CN_TOPICS = [
  chapter('ipv4-addressing', 'IPv4 Addressing, Subnetting and Supernetting', {
    classful: 'Classful addressing', cidr: 'Classless addressing (CIDR)', subnetting: 'Subnetting',
    supernetting: 'Supernetting and route aggregation', prefix: 'Longest-prefix matching',
  }),
  chapter('error-control', 'Error Control', {
    parity: 'Simple parity', '2d-parity': 'Two-dimensional parity', checksum: 'Checksum', crc: 'Cyclic redundancy check (CRC)',
    hamming: 'Hamming codes and Hamming distance', detection: 'Error detection and correction',
  }),
  chapter('dll-flow-control', 'Data Link Layer Flow Control and Delays', {
    delays: 'Transmission, propagation, queuing and processing delays', sw: 'Stop-and-Wait and Stop-and-Wait ARQ',
    gbn: 'Go-Back-N', sr: 'Selective Repeat', window: 'Sliding windows, sequence numbers and utilization',
  }),
  chapter('ipv4-header', 'IPv4 Header and Fragmentation', {
    header: 'Header fields, options and TTL', fragmentation: 'Fragmentation, MTU and reassembly',
  }),
  chapter('tcp', 'Transmission Control Protocol (TCP)', {
    header: 'TCP header and flags', wrap: 'Sequence numbers and wraparound time', open: 'Connection establishment',
    transfer: 'Data transfer and acknowledgments', close: 'Connection termination', states: 'TCP state transitions',
    flow: 'TCP flow control and window scaling', error: 'TCP error control and retransmission', timers: 'TCP timer management',
    congestion: 'TCP congestion control', shaping: 'Traffic shaping and token buckets', sockets: 'TCP sockets',
  }),
  chapter('udp', 'User Datagram Protocol (UDP)', {
    header: 'UDP header and ports', uses: 'Uses of UDP and UDP sockets', comparison: 'TCP vs. UDP',
  }),
  chapter('mac', 'Media Access Control', {
    aloha: 'Pure and Slotted ALOHA', csma: 'CSMA', cd: 'CSMA/CD and backoff', ca: 'CSMA/CA and IEEE 802.11',
    reservation: 'Reservation', polling: 'Polling', token: 'Token passing and Token Ring',
    fdma: 'FDMA', tdma: 'TDMA and statistical multiplexing', cdma: 'CDMA', ethernet: 'Ethernet frames and MAC addressing',
  }),
  chapter('routing', 'Routing Protocols and Algorithms', {
    shortest: 'Shortest-path routing', flooding: 'Flooding', dv: 'Distance-vector routing, RIP and count-to-infinity',
    ls: 'Link-state routing and OSPF', bgp: 'BGP and interdomain routing', forwarding: 'Routing, forwarding and protocol comparisons',
  }),
  chapter('switching', 'Switching', {
    circuit: 'Circuit switching', packet: 'Packet switching and store-and-forward', vc: 'Virtual-circuit switching',
    datagram: 'Datagram switching', comparison: 'Circuit vs. packet switching',
  }),
  chapter('application', 'Application Layer Protocols', {
    dns: 'DNS', smtp: 'SMTP', ftp: 'FTP', http: 'HTTP', email: 'Email, POP3 and IMAP', protocols: 'Application protocol comparisons',
  }),
  chapter('ip-support', 'IP Support Protocols', {
    arp: 'ARP', rarp: 'RARP', dhcp: 'DHCP', icmp: 'ICMP and traceroute', resolution: 'Address resolution protocols',
  }),
  chapter('stacks', 'OSI and TCP/IP Protocol Stacks', {
    osi: 'OSI model and layer functions', tcpip: 'TCP/IP model and encapsulation',
  }),
  chapter('misc', 'Miscellaneous Networking Topics', {
    nat: 'Network Address Translation (NAT)', bridging: 'Ethernet bridging and LAN switches',
    framing: 'Data link framing and bit stuffing', physical: 'Serial communication and physical-layer encoding',
    devices: 'Network devices and topologies', security: 'Firewalls and network security',
    review: 'Other networking questions',
  }),
];

export function cnSelection(topicId, subtopicId) {
  const topic = CN_TOPICS.find(({ id }) => id === topicId);
  if (!topic || (subtopicId && !Object.hasOwn(topic.subtopics, subtopicId))) return null;
  return { topic, subtopicId, title: subtopicId ? topic.subtopics[subtopicId] : topic.title };
}
