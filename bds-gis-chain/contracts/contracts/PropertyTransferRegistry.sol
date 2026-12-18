// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Records signed transfer state transitions using opaque identifiers only.
contract PropertyTransferRegistry {
    enum Status { None, Pending, Accepted, Rejected, Cancelled, Expired }

    struct Transfer {
        bytes32 propertyKey;
        address seller;
        address buyer;
        uint64 expiresAt;
        Status status;
    }

    uint64 public constant OFFER_TTL = 7 days;
    address public immutable owner;
    bytes32 public immutable deploymentId;
    mapping(address => bool) public registrars;
    mapping(bytes32 => address) public managerOf;
    mapping(bytes32 => Transfer) public transfers;
    mapping(bytes32 => bytes32) public activeTransferOf;

    event RegistrarUpdated(address indexed account, bool allowed);
    event PropertyManagerInitialized(bytes32 indexed propertyKey, address manager);
    event TransferProposed(bytes32 indexed operationId, bytes32 indexed transferKey, bytes32 indexed propertyKey, address seller, address buyer, uint64 expiresAt);
    event TransferResolved(bytes32 indexed operationId, bytes32 indexed transferKey, bytes32 indexed propertyKey, Status status, address actor);

    modifier onlyOwner() { require(msg.sender == owner, "owner only"); _; }
    modifier onlyRegistrar() { require(registrars[msg.sender], "registrar only"); _; }

    constructor(bytes32 deploymentId_) {
        require(deploymentId_ != bytes32(0), "empty deployment id");
        owner = msg.sender;
        deploymentId = deploymentId_;
        registrars[msg.sender] = true;
    }

    function setRegistrar(address account, bool allowed) external onlyOwner {
        require(account != address(0), "zero address");
        registrars[account] = allowed;
        emit RegistrarUpdated(account, allowed);
    }

    /// @dev Backend can initialize a property manager once after verifying account ownership.
    function initializeProperty(bytes32 propertyKey, address manager) external onlyRegistrar {
        require(propertyKey != bytes32(0) && manager != address(0), "invalid property manager");
        require(managerOf[propertyKey] == address(0), "manager already initialized");
        managerOf[propertyKey] = manager;
        emit PropertyManagerInitialized(propertyKey, manager);
    }

    function propose(bytes32 operationId, bytes32 transferKey, bytes32 propertyKey, address buyer) external {
        require(operationId != bytes32(0) && transferKey != bytes32(0) && propertyKey != bytes32(0), "empty identifier");
        require(buyer != address(0) && buyer != msg.sender, "invalid buyer");
        require(managerOf[propertyKey] == msg.sender, "seller only");
        require(activeTransferOf[propertyKey] == bytes32(0), "transfer already pending");
        require(transfers[transferKey].status == Status.None, "transfer key used");
        uint64 expiresAt = uint64(block.timestamp + OFFER_TTL);
        transfers[transferKey] = Transfer(propertyKey, msg.sender, buyer, expiresAt, Status.Pending);
        activeTransferOf[propertyKey] = transferKey;
        emit TransferProposed(operationId, transferKey, propertyKey, msg.sender, buyer, expiresAt);
    }

    function accept(bytes32 operationId, bytes32 transferKey) external {
        Transfer storage item = transfers[transferKey];
        require(item.status == Status.Pending, "not pending");
        require(block.timestamp <= item.expiresAt, "offer expired");
        require(msg.sender == item.buyer, "buyer only");
        require(managerOf[item.propertyKey] == item.seller, "manager changed");
        item.status = Status.Accepted;
        managerOf[item.propertyKey] = item.buyer;
        delete activeTransferOf[item.propertyKey];
        emit TransferResolved(operationId, transferKey, item.propertyKey, Status.Accepted, msg.sender);
    }

    function reject(bytes32 operationId, bytes32 transferKey) external {
        Transfer storage item = transfers[transferKey];
        require(item.status == Status.Pending, "not pending");
        require(block.timestamp <= item.expiresAt, "offer expired");
        require(msg.sender == item.buyer, "buyer only");
        item.status = Status.Rejected;
        delete activeTransferOf[item.propertyKey];
        emit TransferResolved(operationId, transferKey, item.propertyKey, Status.Rejected, msg.sender);
    }

    function cancel(bytes32 operationId, bytes32 transferKey) external {
        Transfer storage item = transfers[transferKey];
        require(item.status == Status.Pending, "not pending");
        require(block.timestamp <= item.expiresAt, "offer expired");
        require(msg.sender == item.seller, "seller only");
        item.status = Status.Cancelled;
        delete activeTransferOf[item.propertyKey];
        emit TransferResolved(operationId, transferKey, item.propertyKey, Status.Cancelled, msg.sender);
    }

    function expire(bytes32 operationId, bytes32 transferKey) external {
        Transfer storage item = transfers[transferKey];
        require(item.status == Status.Pending, "not pending");
        require(block.timestamp > item.expiresAt, "offer active");
        item.status = Status.Expired;
        delete activeTransferOf[item.propertyKey];
        emit TransferResolved(operationId, transferKey, item.propertyKey, Status.Expired, msg.sender);
    }
}
