// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract Storeverse is Ownable, ReentrancyGuard {
    enum Status { Empty, Funded, Disputed, Released, Refunded }
    struct Record {
        address manager;
        address payable vendor;
        uint256 amount;
        uint256 fundedAt;
        Status status;
        bool delivered;
    }
    mapping(bytes32 => Record) public records;
    uint256 public height = 4120387;
    bytes32 public tip;
    event Funded(bytes32 indexed invoice, bytes32 indexed blockHash);
    event Disputed(bytes32 indexed invoice, bytes32 indexed blockHash);
    event Released(bytes32 indexed invoice, bytes32 indexed blockHash);
    event Refunded(bytes32 indexed invoice, bytes32 indexed blockHash);
    event Anchored(uint256 indexed number, bytes32 indexed blockHash);

    constructor() Ownable(msg.sender) {}
    function renounceOwnership() public override onlyOwner { revert("arbiter required"); }

    bytes32 private permit;
    function authorize(address actor, uint256 value, bytes calldata action) external onlyOwner {
        permit = keccak256(abi.encode(actor, value, action));
    }
    struct Link { uint256 number; bytes32 previous; bytes32 hash; }
    function _append(Link calldata link) internal {
        if (msg.sender != owner()) {
            require(permit == keccak256(abi.encode(msg.sender, msg.value, msg.data)), "not authorized");
        }
        delete permit;
        require(link.number == height + 1 && link.previous == tip && link.hash != 0, "invalid link");
        height = link.number;
        tip = link.hash;
        emit Anchored(height, tip);
    }
    function anchor(Link calldata link) external onlyOwner { _append(link); }

    function deposit(bytes32 key, address payable vendor, Link calldata link) external payable nonReentrant {
        require(key != 0 && records[key].status == Status.Empty && msg.value > 0, "invalid deposit");
        require(vendor != address(0) && vendor != msg.sender && vendor != address(this), "invalid vendor");
        _append(link);
        records[key] = Record(msg.sender, vendor, msg.value, block.timestamp, Status.Funded, false);
        emit Funded(key, link.hash);
    }
    // The database permits release after OTP acceptance, before the final photo.
    function attestCode(bytes32 key) external onlyOwner {
        require(records[key].status == Status.Funded, "not funded");
        records[key].delivered = true;
    }
    function checkpoint() external view returns (uint256, bytes32) { return (height, tip); }
    function confirmDelivery(bytes32 key, Link calldata link) external onlyOwner {
        Record storage r = records[key];
        require((r.status == Status.Funded || r.status == Status.Disputed) && !r.delivered, "invalid delivery");
        _append(link);
        r.delivered = true;
    }
    function dispute(bytes32 key, Link calldata link) external {
        Record storage r = records[key];
        require(r.status == Status.Funded && (msg.sender == r.manager || msg.sender == owner()), "invalid dispute");
        _append(link);
        r.status = Status.Disputed;
        emit Disputed(key, link.hash);
    }
    function release(bytes32 key, Link calldata link) external nonReentrant {
        Record storage r = records[key];
        require(msg.sender == r.manager && r.status == Status.Funded && r.delivered, "invalid release");
        _pay(key, true, link);
    }
    function _approved(bytes32, bool) internal view virtual returns (bool) { return true; }
    function resolve(bytes32 key, bool toVendor, Link calldata link) external onlyOwner nonReentrant {
        require(records[key].status == Status.Disputed, "no dispute");
        require(_approved(key, toVendor), "two approvals required");
        _pay(key, toVendor, link);
    }
    function _deliveryFee(bytes32) internal virtual returns(uint256) { return 0; }
    function _pay(bytes32 key, bool toVendor, Link calldata link) private {
        _append(link);
        Record storage r = records[key];
        r.status = toVendor ? Status.Released : Status.Refunded;
        address payable recipient = toVendor ? r.vendor : payable(r.manager);
        uint256 fee = toVendor ? _deliveryFee(key) : 0;
        (bool ok,) = recipient.call{value: r.amount - fee}("");
        require(ok, "transfer failed");
        if (toVendor) emit Released(key, link.hash);
        else emit Refunded(key, link.hash);
    }
}

// Separate Hardhat checkout. Two of three local reviewers must agree on the
// same outcome. No reviewer can vote twice and approval cannot cross invoices.
contract ReviewedCheckout is Storeverse {
    mapping(bytes32 => address payable) public rider;
    mapping(bytes32 => uint256) public charge;
    event DeliveryPaid(bytes32 indexed invoice, address indexed partner, uint256 fee);
    function confirmWithFee(bytes32 key,address payable partner,uint256 fee,Link calldata link) external onlyOwner {
        Record storage r = records[key];
        require(r.status == Status.Funded && !r.delivered && fee <= r.amount, "invalid delivery");
        require(partner != address(0) && partner != r.vendor && partner != r.manager && partner != address(this),"invalid partner");
        _append(link);
        r.delivered=true;
        rider[key]=partner;
        charge[key]=fee;
    }
    function _deliveryFee(bytes32 key) internal override returns(uint256) {
        uint256 fee=charge[key];
        if(fee>0){
            (bool sent,)=rider[key].call{value:fee}("");
            require(sent,"partner transfer failed");
            emit DeliveryPaid(key,rider[key],fee);
        }
        return fee;
    }
    mapping(address => bool) public reviewers;
    mapping(bytes32 => mapping(address => uint8)) public ballot;
    mapping(bytes32 => mapping(bool => uint8)) public votes;
    event Voted(bytes32 indexed invoice, address indexed reviewer, bool toVendor);

    constructor(address[3] memory members) {
        for (uint i; i < 3; ++i) {
            address a = members[i];
            require(a != address(0) && a != msg.sender && !reviewers[a], "invalid reviewer");
            reviewers[a] = true;
        }
    }
    function vote(bytes32 key, bool toVendor) external {
        Record storage r = records[key];
        require(reviewers[msg.sender] && r.manager != msg.sender && r.vendor != msg.sender, "reviewer only");
        require(r.status == Status.Disputed && ballot[key][msg.sender] == 0, "vote unavailable");
        ballot[key][msg.sender] = toVendor ? 2 : 1;
        votes[key][toVendor]++;
        emit Voted(key, msg.sender, toVendor);
    }
    function _approved(bytes32 key, bool toVendor) internal view override returns (bool) {
        return votes[key][toVendor] >= 2;
    }
}
