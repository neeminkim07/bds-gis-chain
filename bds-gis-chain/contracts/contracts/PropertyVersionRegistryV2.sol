// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Stores salted commitments under opaque, random property identifiers.
/// Property details, codes and personal data must never be passed to this contract.
contract PropertyVersionRegistryV2 {
    struct Version {
        bytes32 commitment;
        uint64 timestamp;
        address registeredBy;
    }

    address public immutable owner;
    bytes32 public immutable deploymentId;
    mapping(address => bool) public writers;
    mapping(bytes32 => bool) public usedOperationIds;
    mapping(bytes32 => Version[]) private versions;

    event WriterUpdated(address indexed account, bool allowed);
    event VersionCommitted(bytes32 indexed operationId, bytes32 indexed propertyKey, bytes32 commitment, uint256 version, uint64 timestamp, address registeredBy);

    modifier onlyOwner() { require(msg.sender == owner, "owner only"); _; }
    modifier onlyWriter() { require(writers[msg.sender], "writer only"); _; }

    constructor(bytes32 deploymentId_) {
        require(deploymentId_ != bytes32(0), "empty deployment id");
        owner = msg.sender;
        deploymentId = deploymentId_;
        writers[msg.sender] = true;
    }

    function setWriter(address account, bool allowed) external onlyOwner {
        require(account != address(0), "zero address");
        writers[account] = allowed;
        emit WriterUpdated(account, allowed);
    }

    function registerVersion(bytes32 operationId, bytes32 propertyKey, bytes32 commitment)
        external onlyWriter returns (uint256 version)
    {
        require(operationId != bytes32(0) && propertyKey != bytes32(0), "empty identifier");
        require(!usedOperationIds[operationId], "operation already used");
        require(commitment != bytes32(0), "empty commitment");
        usedOperationIds[operationId] = true;
        version = versions[propertyKey].length + 1;
        uint64 timestamp = uint64(block.timestamp);
        versions[propertyKey].push(Version(commitment, timestamp, msg.sender));
        emit VersionCommitted(operationId, propertyKey, commitment, version, timestamp, msg.sender);
    }

    function getHistoryCount(bytes32 propertyKey) external view returns (uint256) {
        return versions[propertyKey].length;
    }

    function getVersion(bytes32 propertyKey, uint256 version)
        external view returns (bytes32 commitment, uint64 timestamp, address registeredBy)
    {
        require(version > 0 && version <= versions[propertyKey].length, "version not found");
        Version storage item = versions[propertyKey][version - 1];
        return (item.commitment, item.timestamp, item.registeredBy);
    }
}
