// json_writer.hpp — Bộ ghi JSON thuần C++ (không phụ thuộc thư viện ngoài)
#pragma once

#include <string>
#include <vector>

namespace amb {

class JsonWriter {
public:
    JsonWriter& beginObject();
    JsonWriter& endObject();
    JsonWriter& beginArray();
    JsonWriter& endArray();
    JsonWriter& key(const std::string& k);

    JsonWriter& value(const std::string& v);
    JsonWriter& value(const char* v);
    JsonWriter& value(double v);  // NaN / Inf => null
    JsonWriter& value(int v);
    JsonWriter& value(bool v);
    JsonWriter& null();

    template <typename T>
    JsonWriter& field(const std::string& k, const T& v) {
        key(k);
        return value(v);
    }

    const std::string& str() const { return out_; }

    static std::string escape(const std::string& s);

private:
    void beforeValue();
    std::string out_;
    std::vector<bool> first_;
    bool afterKey_ = false;
};

}  // namespace amb
// json_writer.hpp — Bộ ghi JSON thuần C++ (không phụ thuộc thư viện ngoài)
#pragma once

#include <string>
#include <vector>

namespace amb {

class JsonWriter {
public:
    JsonWriter& beginObject();
    JsonWriter& endObject();
    JsonWriter& beginArray();
    JsonWriter& endArray();
    JsonWriter& key(const std::string& k);

    JsonWriter& value(const std::string& v);
    JsonWriter& value(const char* v);
    JsonWriter& value(double v);
    JsonWriter& value(int v);
    JsonWriter& value(bool v);
    JsonWriter& null();

    template <typename T>
    JsonWriter& field(const std::string& k, const T& v) {
        key(k);
        return value(v);
    }

    const std::string& str() const { return out_; }

    static std::string escape(const std::string& s);

private:
    void beforeValue();
    std::string out_;
    std::vector<bool> first_;
    bool afterKey_ = false;
};

}  // namespace amb

