import { parseAbi } from "viem";

const squaresAbi = [
  {
    type: "function",
    name: "squares",
    stateMutability: "view",
    inputs: [],
    outputs: [{ type: "tuple[100]", components: [{ name: "holder", type: "address" }, { name: "price", type: "uint96" }] }],
  },
] as const;

const restAbi = parseAbi([
  "function pot() view returns (uint256)",
  "function carry() view returns (uint256)",
  "function nextGame() view returns (uint256)",
  "function biddingCloses() view returns (uint64)",
  "function state(uint256) view returns (uint8)",
  "function winners(uint256) view returns (uint8[4])",
  "function balanceOf(address) view returns (uint256)",
  "function withdraw(uint256 amount)",
  "function bid(uint8 square, uint256 price)",
  "event Bid(uint8 indexed square, address indexed bidder, uint256 price, address outbid)",
  "event Returned(uint8 indexed square, address indexed to, uint256 amount, bool credited)",
  "event Settled(uint256 indexed game, uint16[4] home, uint16[4] away, uint8[4] squares)",
  "event Paid(uint256 indexed game, uint8 payout, uint8 square, address indexed to, uint256 amount, bool credited)",
  "event RolledOver(uint256 indexed game, uint8 payout, uint8 square, uint256 carry)",
  "event Voided(uint256 indexed game, uint256 refunded)",
  "error BiddingNotOpen()",
  "error BiddingClosed()",
  "error BiddingOpen()",
  "error BadSquare()",
  "error BadAmount()",
  "error Sanctioned()",
  "error Insufficient()",
]);

export const boardAbi = [...squaresAbi, ...restAbi] as const;

export const erc20Abi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 amount) returns (bool)",
]);
