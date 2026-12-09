// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Anchors SHA-256 fingerprints of property records. Property data stays off-chain.
contract PropertyRegistry {
    struct Version {
        bytes32 dataHash;
        uint64 timestamp;
        address registeredBy;
    }

    address public immutable owner;
    mapping(address => bool) public writers;
    mapping(bytes32 => Version[]) private versions;

    event WriterUpdated(address indexed account, bool allowed);
    event VersionRegistered(string indexed code, bytes32 indexed dataHash, uint256 version, uint64 timestamp, address registeredBy);

    modifier onlyOwner() {
        require(msg.sender == owner, "owner only");
        _;
    }

    modifier onlyWriter() {
        require(writers[msg.sender], "writer only");
        _;
    }

    constructor() {
        owner = msg.sender;
        writers[msg.sender] = true;
    }

    function setWriter(address account, bool allowed) external onlyOwner {
        require(account != address(0), "zero address");
        writers[account] = allowed;
        emit WriterUpdated(account, allowed);
    }

    function registerVersion(string calldata code, bytes32 dataHash) external onlyWriter returns (uint256 version) {
        require(bytes(code).length > 0 && bytes(code).length <= 64, "invalid code");
        require(dataHash != bytes32(0), "empty hash");
        bytes32 key = keccak256(bytes(code));
        version = versions[key].length + 1;
        uint64 timestamp = uint64(block.timestamp);
        versions[key].push(Version(dataHash, timestamp, msg.sender));
        emit VersionRegistered(code, dataHash, version, timestamp, msg.sender);
    }

    function getHistoryCount(string calldata code) external view returns (uint256) {
        return versions[keccak256(bytes(code))].length;
    }

    function getLatest(string calldata code)
        external view returns (bytes32 dataHash, uint256 version, uint64 timestamp, address registeredBy)
    {
        Version[] storage history = versions[keccak256(bytes(code))];
        require(history.length > 0, "version not found");
        Version storage item = history[history.length - 1];
        return (item.dataHash, history.length, item.timestamp, item.registeredBy);
    }

    function getVersion(string calldata code, uint256 version)
        external view returns (bytes32 dataHash, uint64 timestamp, address registeredBy)
    {
        require(version > 0 && version <= versions[keccak256(bytes(code))].length, "version not found");
        Version storage item = versions[keccak256(bytes(code))][version - 1];
        return (item.dataHash, item.timestamp, item.registeredBy);
    }
}
